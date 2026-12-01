import {useEffect,useRef,useState} from 'react';import {Routes,Route,Link} from 'react-router-dom';
import axios from 'axios';import {io} from 'socket.io-client';import {Upload as UpIcon,Trash2,EyeOff,Check} from 'lucide-react';
const api=axios.create({withCredentials:true});
const Nav=()=><nav><b>Memora</b><Link to="/">Home</Link><Link to="/upload">Upload</Link><Link to="/display">Slideshow</Link><Link to="/privacy">Privacy</Link></nav>;
const Home=()=><><Nav/><div className="hero"><h1>Your memories deserve the spotlight</h1><p>Share your moments and watch them become part of our living photo wall.</p><Link className="btn" to="/upload">Upload your photos</Link><Link className="btn g" to="/display">View slideshow</Link></div></>;
function Upload(){
  const [me,setMe]=useState(null),[name,setName]=useState(''),[email,setEmail]=useState(''),[files,setFiles]=useState([]),[consent,setConsent]=useState(false),[msg,setMsg]=useState(''),[err,setErr]=useState(''),[pct,setPct]=useState(0),[mine,setMine]=useState([]);
  const loadMine=()=>api.get('/api/photos/my-photos').then(r=>setMine(r.data.photos)).catch(()=>{});
  useEffect(()=>{api.get('/api/visitors/me').then(r=>{setMe(r.data.visitor);loadMine()}).catch(()=>{})},[]);
  const reg=async e=>{e.preventDefault();setErr('');try{const r=await api.post('/api/visitors/register',{fullName:name,email});setMe(r.data.visitor)}catch(x){setErr(x.response?.data?.error||'Failed')}};
  const pick=e=>{const all=[...e.target.files],ok=all.filter(f=>['image/jpeg','image/png','image/webp'].includes(f.type)&&f.size<=10485760);setErr(ok.length<all.length?'Some files were skipped (JPG, PNG or WEBP up to 10 MB only)':'');setFiles(p=>[...p,...ok].slice(0,10))};
  const send=async()=>{setErr('');setMsg('');const fd=new FormData();files.forEach(f=>fd.append('photos',f));fd.append('consent',consent);
    try{const r=await api.post('/api/photos/upload',fd,{onUploadProgress:p=>setPct(Math.round(100*p.loaded/(p.total||1)))});const f=r.data.results.filter(x=>!x.ok);setMsg(`${r.data.results.length-f.length} photo(s) uploaded.`+(r.data.status==='pending'?' They will appear after approval.':' They are on the slideshow now.'));if(f.length)setErr(f.map(x=>`${x.name}: ${x.error}`).join('; '));setFiles([]);loadMine()}
    catch(x){setErr(x.response?.data?.results?.map(y=>`${y.name}: ${y.error}`).join('; ')||x.response?.data?.error||'Upload failed')}setPct(0)};
  const del=async id=>{await api.delete('/api/photos/'+id);loadMine()};
  return <><Nav/><div className="w">
    {!me?<form className="card" onSubmit={reg}><h2>Tell us your name</h2><input placeholder="Full name" value={name} onChange={e=>setName(e.target.value)} required/><input type="email" placeholder="Email (optional)" value={email} onChange={e=>setEmail(e.target.value)}/><button>Continue</button></form>
    :<div className="card"><h2>Welcome back, {me.full_name}</h2>
      <label><UpIcon size={16}/> Choose up to 10 photos<input type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={pick}/></label>
      <div className="grid">{files.map((f,i)=><div key={i}><img src={URL.createObjectURL(f)}/><button className="g" onClick={()=>setFiles(files.filter((_,j)=>j!==i))}>Remove</button></div>)}</div>
      <p><label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I confirm that I have permission to upload these photographs and agree that they may be displayed publicly on the event slideshow.</label></p>
      <button disabled={!files.length||!consent||pct>0} onClick={send}>{pct?`Uploading ${pct}%`:'Upload photos'}</button></div>}
    {msg&&<p className="ok">{msg}</p>}{err&&<p className="err">{err}</p>}
    {mine.length>0&&<div className="card"><h3>Your photos</h3><div className="grid">{mine.map(p=><div key={p.id}><img src={p.url}/><button className="g" onClick={()=>del(p.id)}><Trash2 size={14}/> Delete</button></div>)}</div></div>}
  </div></>}
function Display(){
  const [list,setList]=useState([]),[cfg,setCfg]=useState({photo_duration:8,transition_type:'fade',autoplay:1}),[i,setI]=useState(0);const ids=useRef(new Set());
  useEffect(()=>{const add=p=>{if(ids.current.has(p.id))return;ids.current.add(p.id);setList(l=>[...l,p])};
    const sync=()=>api.get('/api/photos/slideshow').then(r=>{setCfg(r.data.settings);[...r.data.photos].reverse().forEach(add)});sync();
    const s=io();s.on('photo:new',add);s.on('photo:removed',({id})=>{ids.current.delete(id);setList(l=>l.filter(p=>p.id!==id))});s.on('settings',setCfg);s.on('reconnect',sync);s.io.on('reconnect',sync);return()=>s.close()},[]);
  useEffect(()=>{if(!cfg.autoplay||list.length<2)return;const t=setInterval(()=>setI(x=>x+1),cfg.photo_duration*1000);return()=>clearInterval(t)},[cfg,list.length]);
  useEffect(()=>{const f=()=>document.documentElement.requestFullscreen?.().catch(()=>{});window.addEventListener('click',f,{once:true})},[]);
  const cur=list.length?list[i%list.length]:null;
  return <div className={'tv '+cfg.transition_type}>{cur?<img key={cur.id} src={cur.url}/>:<div style={{textAlign:'center'}}><h1>Waiting for the first photo</h1><p>Open the upload page to share yours.</p></div>}</div>}
function Admin(){
  const [tk,setTk]=useState(sessionStorage.getItem('at')),[u,setU]=useState(''),[p,setP]=useState(''),[err,setErr]=useState(''),[st,setSt]=useState(null),[ph,setPh]=useState([]),[vs,setVs]=useState([]),[q,setQ]=useState(''),[cfg,setCfg]=useState(null);
  const H={headers:{Authorization:'Bearer '+tk}};
  const load=()=>{api.get('/api/admin/dashboard',H).then(r=>setSt(r.data)).catch(()=>{sessionStorage.removeItem('at');setTk(null)});
    api.get('/api/admin/photos?search='+q,H).then(r=>setPh(r.data.photos));api.get('/api/admin/visitors?search='+q,H).then(r=>setVs(r.data.visitors));api.get('/api/admin/settings',H).then(r=>setCfg(r.data))};
  useEffect(()=>{if(tk)load()},[tk]);
  const login=async e=>{e.preventDefault();try{const r=await api.post('/api/admin/login',{username:u,password:p});sessionStorage.setItem('at',r.data.token);setTk(r.data.token)}catch(x){setErr(x.response?.data?.error||'Failed')}};
  const act=async(m,id,s)=>{await (m==='delete'?api.delete(`/api/admin/photos/${id}`,H):api.patch(`/api/admin/photos/${id}${s}`,{},H));load()};
  if(!tk)return <><Nav/><form className="card w" onSubmit={login}><h2>Admin login</h2><input placeholder="Username" value={u} onChange={e=>setU(e.target.value)}/><input type="password" placeholder="Password" value={p} onChange={e=>setP(e.target.value)}/><button>Log in</button><p className="err">{err}</p></form></>;
  return <><Nav/><div className="w" style={{maxWidth:1000}}><button className="g" onClick={()=>{sessionStorage.removeItem('at');setTk(null)}}>Log out</button>
    {st&&<div className="card">Visitors {st.visitors} · Photos {st.photos} · Approved {st.approved} · Pending {st.pending} · Hidden {st.hidden}</div>}
    {cfg&&<div className="card"><h3>Slideshow settings</h3>Seconds per photo<input type="number" value={cfg.photo_duration} onChange={e=>setCfg({...cfg,photo_duration:e.target.value})}/>
      <select value={cfg.transition_type} onChange={e=>setCfg({...cfg,transition_type:e.target.value})}><option>fade</option><option>zoom</option></select>
      <label><input type="checkbox" checked={!!cfg.autoplay} onChange={e=>setCfg({...cfg,autoplay:e.target.checked})}/> Autoplay</label> <label><input type="checkbox" checked={!!cfg.require_approval} onChange={e=>setCfg({...cfg,require_approval:e.target.checked})}/> Require approval for new photos</label><br/>
      <button onClick={()=>api.put('/api/admin/settings',cfg,H).then(load)}>Save settings</button></div>}
    <input placeholder="Search by visitor name, press Enter" value={q} onChange={e=>setQ(e.target.value)} onKeyUp={e=>e.key==='Enter'&&load()}/>
    <div className="grid">{ph.map(x=><div className="card" key={x.id} style={{padding:8}}><img src={x.url+'?t='+tk}/><small>{x.full_name} · {x.approval_status}</small><br/>
      <button title="Approve" onClick={()=>act('patch',x.id,'/approve')}><Check size={14}/></button><button title="Hide" className="g" onClick={()=>act('patch',x.id,'/hide')}><EyeOff size={14}/></button><button title="Delete" className="g" onClick={()=>act('delete',x.id)}><Trash2 size={14}/></button></div>)}</div>
    <div className="card"><h3>Visitors</h3>{vs.map(v=><div key={v.id}>{v.full_name} · {v.photos} photos · {new Date(v.created_at).toLocaleDateString()}</div>)}</div></div></>}
const Privacy=()=><><Nav/><div className="w"><div className="card"><h2>Privacy policy</h2><p>We store your name, optional email, and your photos. Photos are shown publicly on the event slideshow only after you consent. Camera and location metadata is removed from every photo. Your browser is recognised by a random token in a cookie (only its hash is stored); we never use face recognition. Email and phone are never shown publicly. To remove a photo, delete it from the Upload page or ask the event admin.</p></div></div></>;
export default()=><Routes><Route path="/" element={<Home/>}/><Route path="/upload" element={<Upload/>}/><Route path="/display" element={<Display/>}/><Route path="/admin" element={<Admin/>}/><Route path="/privacy" element={<Privacy/>}/></Routes>;
