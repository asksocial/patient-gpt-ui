"use client";

import { useEffect, useRef, useState } from "react";
import { QUESTION, THEMES } from "./content";
import { TypedText, typeText } from "./HomepageMotion";
import styles from "./homepage.module.css";

const HELPER_START = 300 + QUESTION.length * 35 + 150;
const THEMES_START = HELPER_START + 100;
const EVIDENCE_START = THEMES_START + (THEMES.length - 1) * 80 + 350;

export default function AskPreview() {
  const [selected, setSelected] = useState(0);
  const [phase, setPhase] = useState("initial");
  const panel = useRef(null);
  const selectedIndex = useRef(0);
  const pending = useRef(null);
  const stopped = useRef(false);
  const cancelIntro = useRef(null);
  const theme = THEMES[selected];

  function selectTheme(index) {
    if (pending.current !== null || selectedIndex.current === index) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      selectedIndex.current = index;
      setSelected(index);
      setPhase("initial");
      return;
    }
    setPhase("leaving");
    pending.current = window.setTimeout(() => {
      selectedIndex.current = index;
      setSelected(index);
      setPhase("entering");
      pending.current = null;
    }, 150);
  }

  useEffect(() => {
    if (!("IntersectionObserver" in window)) return;
    const element = panel.current;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let introPlayed = false;
    let ready = false;
    let timer;
    let introTimer;
    let stopTyping;

    function scheduleCycle() {
      window.clearTimeout(timer);
      if (!ready || stopped.current || !visible || document.hidden || preference.matches) return;
      timer = window.setTimeout(() => {
        selectTheme((selectedIndex.current + 1) % THEMES.length);
        scheduleCycle();
      }, 5000);
    }

    function finishIntro() {
      delete element.dataset.intro;
      stopTyping?.();
      window.clearTimeout(introTimer);
      ready = true;
      scheduleCycle();
    }

    cancelIntro.current = finishIntro;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.4;
      if (visible && !introPlayed && !preference.matches && !stopped.current) {
        introPlayed = true;
        element.dataset.intro = "playing";
        stopTyping = typeText(element, 35, 300);
        introTimer = window.setTimeout(finishIntro, EVIDENCE_START + 450);
      }
      scheduleCycle();
    }, { threshold: 0.4 });

    function updateMotion() {
      if (preference.matches) {
        finishIntro();
        window.clearTimeout(pending.current);
        pending.current = null;
        setPhase("initial");
      }
      scheduleCycle();
    }

    observer.observe(element);
    document.addEventListener("visibilitychange", scheduleCycle);
    preference.addEventListener("change", updateMotion);

    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", scheduleCycle);
      preference.removeEventListener("change", updateMotion);
      window.clearTimeout(timer);
      window.clearTimeout(introTimer);
      window.clearTimeout(pending.current);
      pending.current = null;
      delete element.dataset.intro;
      stopTyping?.();
      cancelIntro.current = null;
    };
  }, []);

  function stopCycle() {
    stopped.current = true;
    cancelIntro.current?.();
  }

  function moveFocus(event, index) {
    const offsets = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 2, ArrowUp: -2 };
    const offset = offsets[event.key];
    if (offset === undefined) return;
    event.preventDefault();
    const buttons = event.currentTarget.parentElement.querySelectorAll("button");
    buttons[(index + offset + THEMES.length) % THEMES.length].focus();
  }

  return (
    <section
      id="example-answer"
      aria-label="Illustrative AskSocial answer"
      ref={panel}
      className={styles.ask}
      onPointerEnter={stopCycle}
      style={{ "--helper-start": `${HELPER_START}ms`, "--themes-start": `${THEMES_START}ms`, "--evidence-start": `${EVIDENCE_START}ms` }}
    >
      <div className={styles.askHeader}>
        <span className={styles.askMark}><span aria-hidden="true">✦ </span>Ask</span>
        <span>Illustrative answer</span>
      </div>
      <div className={styles.question}><TypedText text={QUESTION} /></div>
      <p className={styles.askHelper}>Themes found — select one to see the evidence</p>
      <div className={styles.themes} role="group" aria-label="Themes">
        {THEMES.map(({ id, name, tag, color }, index) => (
          <button
            key={id}
            type="button"
            aria-pressed={index === selected}
            aria-controls="example-evidence"
            style={{ "--i": index }}
            onFocus={stopCycle}
            onKeyDown={(event) => moveFocus(event, index)}
            onClick={() => {
              stopCycle();
              if (pending.current !== null) {
                window.clearTimeout(pending.current);
                pending.current = null;
                setPhase("initial");
              }
              selectTheme(index);
            }}
          >
            <span className={styles.chip} data-tone={color}>{tag}</span>
            <span>{name}</span>
          </button>
        ))}
      </div>
      <div id="example-evidence" className={styles.evidence} aria-live="polite" aria-atomic="true">
        <p>Evidence for <strong>{theme.name}</strong></p>
        <div className={styles.quoteStack}>
          {THEMES.map(({ id, quotes }) => {
            const active = id === theme.id;
            return (
              <div key={id} className={styles.quotes} aria-hidden={!active} data-phase={active ? phase : undefined}>
                {quotes.map(({ text, source }, index) => (
                  <figure key={text} style={{ "--i": index }}>
                    <blockquote>“{text}”</blockquote>
                    <figcaption><span>{source}</span> Illustrative</figcaption>
                  </figure>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
