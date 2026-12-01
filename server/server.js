require('dotenv').config({path:'../.env'});require('dotenv').config();
const express=require('express'),http=require('http'),path=require('path'),fs=require('fs'),crypto=require('crypto');
const helmet=require('helmet'),cors=require('cors'),cookie=require('cookie-parser'),rate=require('express-rate-limit');
const multer=require('multer'),sharp=require('sharp'),FT=require('file-type'),bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken');
const mysql=require('mysql2/promise'),{Server}=require('socket.io');
const E=process.env,CLIENT=E.CLIENT_URL||'http://localhost:5173',UP=path.resolve(E.UPLOAD_DIR||'uploads');
const db=mysql.createPool({host:E.DATABASE_HOST,user:E.DATABASE_USER,password:E.DATABASE_PASSWORD,database:E.DATABASE_NAME||'memora',connectionLimit:10});
const app=express(),srv=http.createServer(app),io=new Server(srv,{cors:{origin:CLIENT,credentials:true}});
fs.mkdirSync(UP,{recursive:true});
app.use(helmet({crossOriginResourcePolicy:{policy:'cross-origin'}}),cors({origin:CLIENT,credentials:true}),express.json({limit:'50kb'}),cookie());
const h=f=>(q,s,n)=>Promise.resolve(f(q,s,n)).catch(n),bad=(s,m)=>Object.assign(new Error(m),{status:s});
const sha=t=>crypto.createHash('sha256').update(t).digest('hex'),url=p=>`/media/${p.stored_filename}`;
const settings=async()=>(await db.query('SELECT * FROM slideshow_settings WHERE id=1'))[0][0];
const visitor=async q=>{const t=q.cookies.vt;if(!t)return null;return(await db.query('SELECT id,full_name,created_at FROM visitors WHERE visitor_token_hash=?',[sha(t)]))[0][0]||null};
const needV=h(async(q,s,n)=>{q.v=await visitor(q);if(!q.v)throw bad(401,'Register first');n()});
const needA=(q,s,n)=>{try{q.a=jwt.verify((q.headers.authorization||'').replace('Bearer ',''),E.JWT_SECRET);n()}catch{n(bad(401,'Admin login required'))}};
app.use('/api',rate({windowMs:60000,limit:300}));const strict=rate({windowMs:60000,limit:20});
app.post('/api/visitors/register',strict,h(async(q,s)=>{
  const ex=await visitor(q);if(ex)return s.json({visitor:ex,returning:true});
  const name=String(q.body.fullName||'').trim(),email=String(q.body.email||'').trim()||null,phone=String(q.body.phone||'').trim()||null;
  if(name.length<2||name.length>120)throw bad(400,'Enter your full name');
  if(email&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))throw bad(400,'Invalid email');
  const tok=crypto.randomBytes(32).toString('hex');
  const [r]=await db.query('INSERT INTO visitors(full_name,email,phone,visitor_token_hash) VALUES(?,?,?,?)',[name,email,phone,sha(tok)]);
  s.cookie('vt',tok,{httpOnly:true,sameSite:'lax',secure:E.NODE_ENV==='production',maxAge:365*864e5});
  s.status(201).json({visitor:{id:r.insertId,full_name:name},returning:false});}));
app.get('/api/visitors/me',h(async(q,s)=>{const v=await visitor(q);if(!v)return s.status(404).json({error:'Not registered'});s.json({visitor:v})}));
const OK={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
const mu=multer({storage:multer.memoryStorage(),limits:{fileSize:10485760,files:10}});
app.post('/api/photos/upload',strict,needV,mu.array('photos',10),h(async(q,s)=>{
  if(q.body.consent!=='true')throw bad(400,'Consent is required');
  if(!q.files?.length)throw bad(400,'No photos selected');
  const set=await settings(),status=set.require_approval?'pending':'approved';
  const [c]=await db.query('INSERT INTO consents(visitor_id,consent_text_version,consent_status) VALUES(?,?,1)',[q.v.id,'v1']);
  const results=await Promise.all(q.files.map(async f=>{
    try{
      const t=await FT.fromBuffer(f.buffer);if(!t||!OK[t.mime])throw new Error('Unsupported or spoofed file type');
      const {data,info}=await sharp(f.buffer).rotate().toFormat(OK[t.mime]).toBuffer({resolveWithObject:true});
      const file=`${crypto.randomBytes(20).toString('hex')}.${OK[t.mime]}`;
      await fs.promises.writeFile(path.join(UP,file),data,{flag:'wx'});
      let id;try{[{insertId:id}]=await db.query('INSERT INTO photos(visitor_id,consent_id,original_filename,stored_filename,file_path,mime_type,file_size,width,height,approval_status) VALUES(?,?,?,?,?,?,?,?,?,?)',[q.v.id,c.insertId,path.basename(f.originalname).slice(0,255),file,file,t.mime,data.length,info.width,info.height,status])}catch(e){await fs.promises.unlink(path.join(UP,file)).catch(()=>{});throw e}
      if(status==='approved')io.emit('photo:new',{id,url:`/media/${file}`});
      return{ok:true,id,name:f.originalname};
    }catch(e){return{ok:false,name:f.originalname,error:e.message}}}));
  s.status(results.some(r=>r.ok)?201:400).json({results,status});}));
app.get('/api/photos/my-photos',needV,h(async(q,s)=>{const [r]=await db.query("SELECT id,stored_filename,approval_status,uploaded_at FROM photos WHERE visitor_id=? AND deleted_at IS NULL ORDER BY id DESC",[q.v.id]);s.json({photos:r.map(p=>({...p,url:url(p)}))})}));
async function removePhoto(id,file){await db.query('DELETE FROM photos WHERE id=?',[id]);await fs.promises.unlink(path.join(UP,file)).catch(()=>{});io.emit('photo:removed',{id:Number(id)})}
app.delete('/api/photos/:id',needV,h(async(q,s)=>{const [r]=await db.query('SELECT stored_filename FROM photos WHERE id=? AND visitor_id=?',[q.params.id,q.v.id]);if(!r[0])throw bad(404,'Photo not found');await removePhoto(q.params.id,r[0].stored_filename);s.json({ok:true})}));
app.get('/api/photos/slideshow',h(async(q,s)=>{const set=await settings();const [r]=await db.query("SELECT id,stored_filename FROM photos WHERE approval_status='approved' AND deleted_at IS NULL ORDER BY id DESC LIMIT 500");s.json({settings:set,photos:r.map(p=>({id:p.id,url:url(p)}))})}));
app.get('/media/:file',h(async(q,s)=>{if(!/^[a-f0-9]{40}\.(jpg|png|webp)$/.test(q.params.file))throw bad(404,'Not found');
  const [r]=await db.query("SELECT approval_status,visitor_id FROM photos WHERE stored_filename=? AND deleted_at IS NULL",[q.params.file]);
  const v=await visitor(q);const own=v&&r[0]&&r[0].visitor_id===v.id;let adm=false;try{jwt.verify(q.query.t||'',E.JWT_SECRET);adm=true}catch{}
  if(!r[0]||(r[0].approval_status!=='approved'&&!own&&!adm))throw bad(404,'Not found');
  s.set('Cache-Control','private, max-age=60').sendFile(path.join(UP,q.params.file))}));
app.post('/api/admin/login',strict,h(async(q,s)=>{const [r]=await db.query('SELECT * FROM admins WHERE username=?',[String(q.body.username||'')]);
  if(!r[0]||!await bcrypt.compare(String(q.body.password||''),r[0].password_hash))throw bad(401,'Invalid credentials');
  s.json({token:jwt.sign({id:r[0].id},E.JWT_SECRET,{expiresIn:'8h'})})}));
const A=express.Router();A.use(needA);app.use('/api/admin',A);
A.get('/dashboard',h(async(q,s)=>{const c=async x=>(await db.query(x))[0][0].n;
  s.json({visitors:await c('SELECT COUNT(*) n FROM visitors'),photos:await c('SELECT COUNT(*) n FROM photos WHERE deleted_at IS NULL'),approved:await c("SELECT COUNT(*) n FROM photos WHERE approval_status='approved' AND deleted_at IS NULL"),pending:await c("SELECT COUNT(*) n FROM photos WHERE approval_status='pending' AND deleted_at IS NULL"),hidden:await c("SELECT COUNT(*) n FROM photos WHERE approval_status='hidden' AND deleted_at IS NULL")})}));
A.get('/photos',h(async(q,s)=>{const [r]=await db.query("SELECT p.id,p.stored_filename,p.approval_status,p.uploaded_at,v.full_name FROM photos p JOIN visitors v ON v.id=p.visitor_id WHERE p.deleted_at IS NULL AND v.full_name LIKE ? ORDER BY p.id DESC LIMIT 200",[`%${q.query.search||''}%`]);s.json({photos:r.map(p=>({...p,url:url(p)}))})}));
const setStatus=st=>h(async(q,s)=>{const [r]=await db.query('SELECT id,stored_filename FROM photos WHERE id=? AND deleted_at IS NULL',[q.params.id]);if(!r[0])throw bad(404,'Photo not found');
  await db.query('UPDATE photos SET approval_status=? WHERE id=?',[st,q.params.id]);
  st==='approved'?io.emit('photo:new',{id:r[0].id,url:url(r[0])}):io.emit('photo:removed',{id:r[0].id});s.json({ok:true})});
A.patch('/photos/:id/approve',setStatus('approved'));A.patch('/photos/:id/hide',setStatus('hidden'));
A.delete('/photos/:id',h(async(q,s)=>{const [r]=await db.query('SELECT stored_filename FROM photos WHERE id=?',[q.params.id]);if(!r[0])throw bad(404,'Photo not found');await removePhoto(q.params.id,r[0].stored_filename);s.json({ok:true})}));
A.get('/visitors',h(async(q,s)=>{const [r]=await db.query("SELECT v.id,v.full_name,v.created_at,COUNT(p.id) photos FROM visitors v LEFT JOIN photos p ON p.visitor_id=v.id AND p.deleted_at IS NULL WHERE v.full_name LIKE ? GROUP BY v.id ORDER BY v.id DESC LIMIT 200",[`%${q.query.search||''}%`]);s.json({visitors:r})}));
A.get('/settings',h(async(q,s)=>s.json(await settings())));
A.put('/settings',h(async(q,s)=>{const d=Math.min(120,Math.max(2,parseInt(q.body.photo_duration)||8)),t=['fade','zoom'].includes(q.body.transition_type)?q.body.transition_type:'fade';
  await db.query('UPDATE slideshow_settings SET photo_duration=?,transition_type=?,autoplay=?,require_approval=? WHERE id=1',[d,t,q.body.autoplay?1:0,q.body.require_approval?1:0]);const n=await settings();io.emit('settings',n);s.json(n)}));
app.use((e,q,s,n)=>{if(e instanceof multer.MulterError)e.status=400,e.message=e.code==='LIMIT_FILE_SIZE'?'File exceeds 10 MB':e.message;
  if(!e.status)console.error(e);s.status(e.status||500).json({error:e.status?e.message:'Server error'})});
(async()=>{if(!E.JWT_SECRET||!E.ADMIN_PASSWORD)throw new Error('Set JWT_SECRET and ADMIN_PASSWORD in .env');
  const [a]=await db.query('SELECT id FROM admins LIMIT 1');if(!a[0])await db.query('INSERT INTO admins(username,password_hash) VALUES(?,?)',[E.ADMIN_USERNAME||'admin',await bcrypt.hash(E.ADMIN_PASSWORD,12)]);
  srv.listen(E.PORT||5000,()=>console.log('Memora API on',E.PORT||5000))})();
