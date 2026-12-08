"use client";

import { createContext, useContext, useId, useRef, useState } from "react";
import styles from "./homepage.module.css";

const DemoRequestContext = createContext(null);

export function DemoRequestButton({ className, arrow = true }) {
  const open = useContext(DemoRequestContext);

  return (
    <button type="button" className={className} aria-haspopup="dialog" onClick={open}>
      Book a demo{arrow && <span aria-hidden="true"> →</span>}
    </button>
  );
}

export default function DemoRequest({ children }) {
  const dialog = useRef(null);
  const sending = useRef(false);
  const trigger = useRef(null);
  const confirmation = useRef(null);
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");
  const [emailDraft, setEmailDraft] = useState("");
  const titleId = useId();
  const descriptionId = useId();

  function open(event) {
    trigger.current = event.currentTarget;
    dialog.current.showModal();
  }

  function close() {
    if (!sending.current) dialog.current.close();
  }

  function reset() {
    if (status === "sent") setStatus("idle");
    setError("");
    trigger.current?.focus();
  }

  async function submit(event) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setStatus("sending");
    setError("");

    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    setEmailDraft(`mailto:hello@asksocial.ai?subject=${encodeURIComponent("AskSocial demo request")}&body=${encodeURIComponent(`Name: ${fields.name}\nEmail: ${fields.email}\nOrganization: ${fields.company}\n\n${fields.message}`)}`);

    try {
      const response = await fetch("/api/demo-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.ok !== true) {
        throw new Error(result?.error || "We couldn’t send your request. Try again or email us below.");
      }
      setStatus("sent");
      window.requestAnimationFrame(() => confirmation.current?.focus());
    } catch (failure) {
      setStatus("idle");
      setError(failure instanceof Error && failure.message !== "Failed to fetch"
        ? failure.message
        : "We couldn’t send your request. Try again or email us below.");
    } finally {
      sending.current = false;
    }
  }

  return (
    <DemoRequestContext.Provider value={open}>
      <div id="asksocial-home" className={styles.home}>
        {children}
        <dialog
          ref={dialog}
          className={styles.demoDialog}
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          onClose={reset}
          onCancel={(event) => { if (sending.current) event.preventDefault(); }}
        >
          <button type="button" className={styles.demoClose} aria-label="Close demo form" onClick={close} disabled={status === "sending"}>×</button>
          <h2 id={titleId}>Book a demo</h2>
          {status === "sent" ? (
            <>
              <p id={descriptionId} ref={confirmation} tabIndex={-1} role="status">Thanks. We’ve received your demo request and will be in touch to arrange a time.</p>
              <button type="button" className={`${styles.button} ${styles.primary}`} onClick={close}>Done</button>
            </>
          ) : (
            <>
              <p id={descriptionId}>Tell us a little about your team. We’ll follow up to arrange a time.</p>
              <form className={styles.demoForm} onSubmit={submit} aria-busy={status === "sending"}>
                <label>Name<input name="name" autoComplete="name" required maxLength={100} /></label>
                <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
                <label>Organization<input name="company" autoComplete="organization" required maxLength={150} /></label>
                <label>What would you like to explore? <span>(optional)</span><textarea name="message" rows={3} maxLength={2000} /></label>
                <div hidden><label>Website<input name="website" tabIndex={-1} autoComplete="off" maxLength={200} /></label></div>
                {error && <div role="alert" className={styles.demoError}>{error} <a href={emailDraft}>Email your request</a></div>}
                <button type="submit" className={`${styles.button} ${styles.primary}`} disabled={status === "sending"}>
                  {status === "sending" ? "Sending…" : "Request a demo"}
                </button>
              </form>
            </>
          )}
        </dialog>
      </div>
    </DemoRequestContext.Provider>
  );
}
