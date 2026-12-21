"use client";

import { useEffect, useId, useRef, useState } from "react";
import { activityFetch } from "../lib/client/requestActivity";
import styles from "./PersonaIntelligencePanel.module.css";
import ExplorationMentionDialog from "./ExplorationMentionDialog";
import { ContentSkeleton } from "./ui/Surface";

export default function AudienceConversationPosts({ context, group, selection, onClose }) {
  const dialog = useRef(null);
  const panel = useRef(null);
  const headingId = useId();
  const contextId = useId();
  useEffect(() => {
    const modal = dialog.current;
    const trigger = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    modal.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      modal.close();
      document.body.style.overflow = previousOverflow;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  const [page, setPage] = useState(1);
  const [selectedPost, setSelectedPost] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const params = new URLSearchParams({ ...context, group: group.id, conversationType: selection.id, role: selection.role || "", page: String(page) });
    activityFetch(`/api/intelligence/conversations?${params}`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok || !data.ok) throw new Error(data.error || "Posts could not be loaded.");
        if (active) setResult(data.evidence);
      }).catch(error => { if (active && error.name !== "AbortError") setError(error.message); });
    return () => { active = false; controller.abort(); };
  }, [context, group.id, selection.id, selection.role, page, attempt]);
  const changePage = next => { setResult(null); setError(""); setPage(next); if (panel.current) panel.current.scrollTop = 0; panel.current?.focus({ preventScroll: true }); };
  return <><dialog ref={dialog} className={styles.evidenceDialog} aria-labelledby={headingId} aria-describedby={contextId} onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className={styles.evidenceHeading}>
      <div>
        <p className={styles.evidenceEyebrow}>Persona Intelligence · Supporting mentions</p>
        <h4 id={headingId}>{selection.label}</h4>
        <p id={contextId} className={styles.evidenceContext}>{group.label}{selection.roleLabel ? ` · ${selection.roleLabel}` : ""} · {context.question ? "Matching the current question" : "Full corpus"}</p>
      </div>
      <button type="button" className={styles.closeEvidence} onClick={onClose} aria-label="Close mentions" autoFocus><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
    </div>
    <section ref={panel} tabIndex={-1} className={styles.evidence} aria-label="Supporting mentions">
    {error ? <div role="alert"><p>{error}</p><button type="button" className={styles.conversationLink} onClick={() => { setError(""); setAttempt(value => value + 1); }}>Retry posts</button></div> : !result ? <ContentSkeleton label="Loading posts…" /> : <>
      <p role="status">{result.total.toLocaleString()} matching posts · Page {result.page} of {result.pages}</p>
      {!result.total ? <p>No posts match this conversation type in this audience and question.</p> : <ul className={styles.postList}>{result.items.map(item => <li key={item.id}>
        <button type="button" className={styles.postOpen} aria-haspopup="dialog" aria-label={`Open full source post: ${item.title || item.text.slice(0, 100)}`} onClick={() => setSelectedPost(item)}>
          <span className={styles.postMeta}>{[item.platform, item.country].filter(Boolean).join(" · ")}</span>
          <span className={styles.postText} style={{ display: "block" }}>{item.text}</span>
          <span className={styles.postOpenHint}>View full mention →</span>
        </button>
        {item.url ? <a className={styles.conversationLink} href={item.url} target="_blank" rel="noreferrer">Open original source ↗</a> : <p>Original source URL unavailable.</p>}
      </li>)}</ul>}
      <div className={styles.pagination}><button type="button" disabled={result.page <= 1} onClick={() => changePage(result.page - 1)}>Previous posts</button><button type="button" disabled={result.page >= result.pages} onClick={() => changePage(result.page + 1)}>Next posts</button></div>
    </>}
    </section>
  </dialog>
    {selectedPost ? <ExplorationMentionDialog kind="source" mention={{ ...selectedPost, countries: selectedPost.country }} theme={selectedPost.title || "Source post"} onClose={() => setSelectedPost(null)} /> : null}
  </>;
}
