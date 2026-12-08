"use client";

import { useEffect } from "react";
import { preconnect, preload, preinit } from "react-dom";
import styles from "./homepage.module.css";

const FONTS = "https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400..600;1,9..144,400..600&family=Inter:wght@400..600&display=swap";
const DISPLAY_FONT = "https://fonts.gstatic.com/s/fraunces/v38/6NU78FyLNQOQZAnv9bYEvDiIdE9Ea92uemAk_WBq8U_9v0c2Wa0KxC9TeP2Xz5c.woff2";

export function typeText(element, speed, delay = 0) {
  const visual = element.querySelector("[data-typed-text]");
  const fullText = visual.textContent;
  let length = 0;
  let interval;
  const begin = window.setTimeout(() => {
    visual.textContent = "";
    interval = window.setInterval(() => {
      visual.textContent = fullText.slice(0, ++length);
      if (length === fullText.length) window.clearInterval(interval);
    }, speed);
  }, delay);
  return () => {
    window.clearTimeout(begin);
    window.clearInterval(interval);
    visual.textContent = fullText;
  };
}

export function HomepageMotion() {
  preconnect("https://fonts.googleapis.com");
  preconnect("https://fonts.gstatic.com", { crossOrigin: "anonymous" });
  preload(DISPLAY_FONT, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  preinit(FONTS, { as: "style", precedence: "default" });

  useEffect(() => {
    const root = document.getElementById("asksocial-home");
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let stopTyping;

    const observer = "IntersectionObserver" in window && new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        target.dataset.revealState = "visible";
        const query = target.querySelector("[data-type-query]");
        if (query) stopTyping = typeText(query, 30);
        observer.unobserve(target);
      }
    }, { threshold: 0.15 });

    function updatePreference() {
      if (!observer) return;
      observer.disconnect();
      const targets = root.querySelectorAll("[data-reveal]");
      if (preference.matches) {
        stopTyping?.();
        for (const target of targets) target.dataset.revealState = "visible";
        return;
      }

      for (const target of targets) {
        if (target.dataset.revealState === "visible") continue;
        const rect = target.getBoundingClientRect();
        if (rect.top < window.innerHeight && rect.bottom > 0) {
          target.dataset.revealState = "visible";
        } else {
          target.dataset.revealState = "waiting";
        }
        observer.observe(target);
      }
    }

    updatePreference();
    preference.addEventListener("change", updatePreference);
    return () => {
      observer && observer.disconnect();
      preference.removeEventListener("change", updatePreference);
      stopTyping?.();
    };
  }, []);

  return null;
}

export function ExampleLink({ className, descriptionId }) {
  function openExample(event) {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const selectedTheme = document.querySelector("#example-answer button[aria-pressed='true']");
    if (!selectedTheme) return;
    // Let the native hash link scroll even without JavaScript, then focus the selected theme.
    window.requestAnimationFrame(() => selectedTheme.focus({ preventScroll: true }));
  }

  return (
    <div className={styles.exampleAction}>
      <a href="#example-answer" className={`${className} ${styles.exampleLink}`} onClick={openExample} aria-describedby={descriptionId}>
        Try the interactive example
        <span className={styles.exampleArrow} aria-hidden="true">→</span>
      </a>
      <span className={styles.exampleConnector} aria-hidden="true" />
    </div>
  );
}

export function TypedText({ text }) {
  return (
    <span data-type-query>
      <span data-type-measure>{text}</span>
      <span data-type-visual aria-hidden="true"><span data-typed-text>{text}</span><span data-caret /></span>
    </span>
  );
}
