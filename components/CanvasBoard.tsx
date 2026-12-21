"use client";
import { liveTransport } from "./live";
import { useEffect, useState } from "react";
import { CaptureUpdateAction, Excalidraw, reconcileElements } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { RemoteExcalidrawElement } from "@excalidraw/excalidraw/data/reconcile";
import "@excalidraw/excalidraw/index.css";

type Avatar = {id:string;name:string;initials:string;hue:number};
type Snapshot = { live:boolean; presenceUnavailable?:boolean; revision:number; members:Avatar[]; scene:null | {elements:RemoteExcalidrawElement[];files:BinaryFiles} };
const stamp = (e:{version:number;versionNonce:number}) => e.version + "/" + e.versionNonce;

export default function CanvasBoard({room,name,onLogout}:{room:string;name:string;onLogout:()=>void}) {
  const [api,setApi] = useState<ExcalidrawImperativeAPI>();
  const [status,setStatus] = useState("Connecting…");
  const [members,setMembers] = useState<Avatar[]>([]);
  const [invite,setInvite] = useState(false);
  const [url,setUrl] = useState("");

  useEffect(()=>{
    if (!api) return;
    const client=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("");
    const known = new Map<string,string>();
    const knownFiles = new Set<string>();
    const abort = new AbortController();
    let revision=-1;
    let timer: ReturnType<typeof setTimeout>;
    let loaded=false;
    let busy=false;
    let dirty=false;
    let scheduled=false;
    function wake() {
      if (abort.signal.aborted) return;
      if (busy) { dirty=true; return; }
      if (scheduled) return;
      clearTimeout(timer);
      scheduled=true;
      timer=setTimeout(sync,60);
    }
    const transport=liveTransport(room,wake,abort.signal);
    const unsubscribe=api.onChange((elements, _state, files) => {
      if (transport.ready() && (elements.some(e=>known.get(e.id)!==stamp(e)) ||
          Object.keys(files).some(id=>!knownFiles.has(id)))) wake();
    });
    async function sync() {
      if (!api || abort.signal.aborted) return;
      scheduled=false;
      busy=true;
      dirty=false;
      const elements=api.getSceneElementsIncludingDeleted().filter(e=>known.get(e.id)!==stamp(e));
      const files=Object.values(api.getFiles()).filter(f=>!knownFiles.has(f.id));
      try {
        if (elements.length || files.length) setStatus("Saving…");
        const res=await transport.send(JSON.stringify({client,revision,elements,files}));
        if (res.status===401) {
          // A revoked or expired session cannot recover by retrying the same cookie.
          setStatus("Session expired · log in again");
          abort.abort();
          return;
        }
        if (!res.ok) throw new Error((await res.json()).message || "Could not save");
        const data:Snapshot=await res.json();
        if (abort.signal.aborted) return;
        if (data.live) transport.open();
        if (data.scene) {
          const incoming = data.scene.elements;
          const merged = reconcileElements(api.getSceneElementsIncludingDeleted(), incoming, api.getAppState());
          const newFiles=Object.values(data.scene.files).filter(f=>!api.getFiles()[f.id]);
          if(newFiles.length) api.addFiles(newFiles);
          api.updateScene({elements:merged,captureUpdate:CaptureUpdateAction.NEVER});
          for(const item of incoming) known.set(item.id,stamp(item));
          Object.keys(data.scene.files).forEach(id=>knownFiles.add(id));
          if (!loaded && merged.some(e=>!e.isDeleted)) api.scrollToContent(merged.filter(e=>!e.isDeleted),{fitToContent:true});
        }
        loaded=true;
        revision=data.revision;
        setMembers(data.members);
        setStatus(data.presenceUnavailable ? "Connected · Presence unavailable" : transport.ready() ? "Connected · Live" : "Connected");
      } catch(error) {
        if(!abort.signal.aborted) setStatus(error instanceof Error && error.message !== "Failed to fetch" ? error.message : "Offline · retrying");
      } finally {
        busy=false;
        if (!abort.signal.aborted) {
          if (dirty) wake();
          else timer=setTimeout(sync,transport.ready()?5000:650);
        }
      }
    }
    function beforeUnload(event:BeforeUnloadEvent) {
      if(api?.getSceneElementsIncludingDeleted().some(e=>known.get(e.id)!==stamp(e))) event.preventDefault();
    }
    window.addEventListener("beforeunload",beforeUnload);
    void sync();
    return ()=>{unsubscribe();abort.abort();clearTimeout(timer);window.removeEventListener("beforeunload",beforeUnload);};
  },[api,room,name]);

  return <main className="board-shell"><header className="board-header">
    <strong>▧ Paperroom</strong>
    <div className="members avatars" aria-label="Participants">{members.map(m=><span key={m.id} className="avatar" title={m.name} aria-label={m.name} role="img" style={{backgroundColor:"hsl("+m.hue+" 65% 30%)"}}>{m.initials}</span>)}</div>
    <small role="status">{status}</small>
    <button onClick={()=>{setUrl(location.href);setInvite(!invite);}}>Invite people</button>
    <button onClick={onLogout}>Log out</button>
  </header>
  {invite && <div className="board-header"><label htmlFor="room-link">Share this room link</label>
    <input id="room-link" readOnly value={url} onFocus={e=>e.target.select()} style={{flex:1,minWidth:0}}/>
    <button onClick={async()=>{try{await navigator.clipboard.writeText(url);setInvite(false);}catch{document.querySelector<HTMLInputElement>("#room-link")?.select();}}}>Copy link</button></div>}
  <div className="editor"><Excalidraw excalidrawAPI={setApi} name="Paperroom" initialData={{appState:{viewBackgroundColor:"#fffefb"}}}/></div></main>;
}
