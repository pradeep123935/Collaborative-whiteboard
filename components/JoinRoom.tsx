"use client";
import dynamic from "next/dynamic";
import { useState } from "react";

const Board = dynamic(() => import("./CanvasBoard"), { ssr: false, loading: () => <p className="loading">Opening canvas…</p> });

export default function JoinRoom() {
  const [session, setSession] = useState<{room: string; name: string}>();
  const [error, setError] = useState("");
  if (session) return <Board {...session} />;
  return <main className="lobby">
    <section className="join-card"><div className="brand"><span aria-hidden="true">▧</span> Paperroom</div>
      <h1>Make room<br/>for ideas.</h1>
      <p>Sketch, map a flow, or work through an idea together on a shared whiteboard.</p>
      <form onSubmit={event => {
        event.preventDefault();
        const name = String(new FormData(event.currentTarget).get("name") || "").trim();
        if (!name) { setError("Enter a display name to join."); return; }
        const url = new URL(location.href);
        const room = url.searchParams.get("room") || Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,"0")).join("");
        if (!/^[a-f0-9]{32}$/.test(room)) { setError("This room link is invalid. Open the homepage to create a room."); return; }
        url.searchParams.set("room",room);
        history.replaceState(null,"",url);
        setSession({ room, name });
      }}>
        <label htmlFor="name">Your display name</label>
        <input id="name" name="name" autoComplete="nickname" placeholder="e.g. Pradeep" required maxLength={40}/>
        {error && <p role="alert">{error}</p>}
        <button>Join whiteboard</button>
      </form>
    </section>
    <div className="sketch" aria-hidden="true"><div className="sketch-node">Idea</div><i></i><div className="sketch-node second">Sketch</div><i></i><div className="sketch-node last">Share</div></div>
  </main>;
}
