"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { Person } from "@/lib/auth";
const Board=dynamic(()=>import("./CanvasBoard"),{ssr:false,loading:()=> <p className="loading">Opening canvas…</p>});

export default function JoinRoom(){
  const [user,setUser]=useState<Person|null>(null);
  const [room,setRoom]=useState("");
  const [signup,setSignup]=useState(false);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState("");
  useEffect(()=>{let active=true; fetch("/api/auth",{cache:"no-store"}).then(r=>r.json()).then(data=>{if(active)setUser(data.user);}).catch(()=>{if(active)setError("Could not check your session.");}).finally(()=>{if(active)setBusy(false);}); return ()=>{active=false;};},[]);
  function join(){
    const url=new URL(location.href);
    const id=url.searchParams.get("room") || Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("");
    if(!/^[a-f0-9]{32}$/.test(id)){setError("Invalid room link. Open the homepage to start a board.");return;}
    url.searchParams.set("room",id);history.replaceState(null,"",url);setRoom(id);
  }
  async function signOut(){
    try {
      const r=await fetch("/api/auth",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"logout"})});
      if(!r.ok) throw Error();
      setUser(null);setRoom("");setSignup(false);setError("");
    }catch{setError("Could not sign out. Try again.");}
  }
  if(user && room)return <><Board room={room} name={user.firstName+" "+user.lastName} onLogout={signOut}/>{error && <p role="alert">{error}</p>}</>;
  return <main className="lobby"><section className="join-card"><div className="brand">▧ Paperroom</div>
    <h1>{user?"Your board.":signup?"Sign up.":"Log in."}</h1>
    {user ? <><p>Signed in as {user.firstName} {user.lastName}.</p><button onClick={join}>Join whiteboard</button> <button onClick={signOut}>Log out</button></> :
    <form key={String(signup)} onSubmit={async event=>{
      event.preventDefault();setBusy(true);setError("");
      const fields=Object.fromEntries(new FormData(event.currentTarget));
      try{
        const r=await fetch("/api/auth",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...fields,action:signup?"signup":"login"})});
        const data=await r.json();if(!r.ok)throw Error(data.message);
        setUser(data.user);join();
      }catch(e){setError(e instanceof Error?e.message:"Please try again.");}finally{setBusy(false);}
    }}>
    {signup && <><label>First name<input name="firstName" autoComplete="given-name" maxLength={40} required/></label><label>Last name<input name="lastName" autoComplete="family-name" maxLength={40} required/></label></>}
    <label>Email<input type="email" name="email" autoComplete="email" required/></label>
    <label>Password<input type="password" name="password" autoComplete={signup?"new-password":"current-password"} minLength={signup?10:1} maxLength={256} required/></label>
    {signup && <small>Use at least 10 characters.</small>}
    <button disabled={busy}>{signup?"Create account and join":"Log in and join"}</button>
    <button className="switch-auth" type="button" disabled={busy} onClick={()=>{setSignup(!signup);setError("");}}>{signup?"Already registered? Log in":"New here? Sign up"}</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    </section><div className="sketch" aria-hidden="true"><div className="sketch-node">Idea</div><i/><div className="sketch-node second">Sketch</div><i/><div className="sketch-node last">Share</div></div></main>;
}
