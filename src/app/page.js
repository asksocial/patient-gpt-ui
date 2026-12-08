import Link from "next/link";
import AskPreview from "../components/homepage/AskPreview";
import DemoRequest, { DemoRequestButton } from "../components/homepage/DemoRequest";
import { HomepageAccountNav, HomepageSignup } from "../components/homepage/HomepageAuth";
import { ExampleLink, HomepageMotion, TypedText } from "../components/homepage/HomepageMotion";
import { APPROVED_CUSTOMER_LOGOS, EXAMPLE_QUERY, FEATURES, FLOW, HORIZONS, STEPS } from "../components/homepage/content";
import styles from "../components/homepage/homepage.module.css";

const title = "AskSocial | AI-powered audience intelligence";
const description = "Ask the internet. Understand the people behind it. Explore conversations, experiences, and emerging narratives across the open web through evidence-backed answers.";

export const metadata = {
  title,
  description,
  alternates: { canonical: "https://asksocial.ai/" },
  openGraph: { title, description, type: "website", url: "https://asksocial.ai/", siteName: "AskSocial" },
  twitter: { card: "summary", title, description },
};

const productLinks = [
  ["How it works", "#how"],
  ["Use cases", "#use-cases"],
];

function LandingWordmark() {
  return (
    <Link className={styles.wordmark} href="/" aria-label="AskSocial home">
      <svg aria-hidden="true" viewBox="0 0 54 36" width="34" height="23">
        <path d="M0 0h26v25H11L0 36V0Z" />
        <path d="M30 3h24v27H30z" />
      </svg>
      <span>Ask<strong>Social</strong></span>
    </Link>
  );
}

function FeatureVignette({ index }) {
  return (
    <div className={styles.vignette} aria-hidden="true">
      {[
        <div key="query" className={styles.bubble}><TypedText text={EXAMPLE_QUERY} /></div>,
        <div key="sources" className={styles.sourceCluster}>
          {[["Forums", "autonomy"], ["Communities", "trust"], ["News", "emerging"], ["Video comments", "backlash"], ["Blogs", "neutral"]].map(([name, tone]) => (
            <span key={name} className={styles.chip} data-tone={tone}>{name}</span>
          ))}
        </div>,
        <svg key="trend" className={styles.trend} viewBox="0 0 240 70" preserveAspectRatio="none">
          <path pathLength="1" d="M1 61 44 59 86 60 125 54 154 50 219 18 239 10" />
          <circle cx="219" cy="18" r="5.5" />
        </svg>,
        <div key="quote" className={`${styles.bubble} ${styles.quoteBubble}`}>“Nobody explained what happens to my data.”</div>,
      ][index]}
    </div>
  );
}

function ProofStrip({ logos }) {
  if (!logos.length) return null;
  return (
    <aside className={styles.proof}>
      <div className={`${styles.container} ${styles.proofRow}`}>
        <p>Built for insights, communications and research teams</p>
        <ul>
          {logos.slice(0, 5).map(({ name, src }) => (
            <li key={name}><span className={styles.logoImage} role="img" aria-label={name} style={{ backgroundImage: `url("${src}")` }} /></li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

function SignalLine() {
  return (
    <div className={styles.signalLine} aria-hidden="true" data-reveal data-timeline-art>
      <svg viewBox="0 0 1000 140" preserveAspectRatio="none">
        <defs>
          <linearGradient id="homepage-signal-gradient">
            <stop offset="0%" stopColor="var(--signal-history)" />
            <stop offset="60%" stopColor="var(--brand)" />
            <stop offset="100%" stopColor="var(--signal)" />
          </linearGradient>
        </defs>
        <line x1="0" y1="134" x2="1000" y2="134" />
        <path pathLength="1" d="M0 117 C60 114 110 115 165 114 S263 113 330 108 S442 104 500 102 S617 101 690 91 S815 76 900 50 S970 31 1000 23" />
      </svg>
      <span className={styles.signalDot} data-horizon="historical" />
      <span className={styles.signalDot} data-horizon="current" />
      <span className={styles.signalDot} data-horizon="emerging" />
    </div>
  );
}

export default function Home() {
  return (
    <DemoRequest>
      <HomepageMotion />
      <a href="#main-content" className={styles.skip}>Skip to content</a>
      <header className={`${styles.container} ${styles.nav}`}>
        <LandingWordmark />
        <nav aria-label="Main navigation">
          <div className={styles.navLinks}>
            {productLinks.map(([name, href]) => <a key={href} href={href}>{name}</a>)}
          </div>
          <div className={styles.navAccount}>
            <HomepageAccountNav primary={`${styles.button} ${styles.primary} ${styles.navButton}`} />
          </div>
        </nav>
      </header>
      <main id="main-content">
        <section className={`${styles.container} ${styles.hero}`} aria-labelledby="home-title">
          <div>
            <p className={`${styles.eyebrow} ${styles.heroEyebrow}`}>Audience intelligence from the open web</p>
            <h1 id="home-title">Understand what people are really saying—<em>and why it matters.</em></h1>
            <p className={styles.lead}>Ask a question in plain language. AskSocial finds the conversations, experiences and emerging narratives behind it—and shows you the evidence.</p>
            <div className={styles.actions}>
              <HomepageSignup className={`${styles.button} ${styles.primary}`}>Get started</HomepageSignup>
              <ExampleLink className={`${styles.button} ${styles.outline}`} descriptionId="example-hint" />
            </div>
            <p className={styles.exampleHint} id="example-hint">Choose a theme in the example panel to see its evidence.</p>
          </div>
          <AskPreview />
        </section>

        <ProofStrip logos={APPROVED_CUSTOMER_LOGOS} />

        <section id="use-cases" className={`${styles.container} ${styles.section}`} aria-labelledby="use-cases-title">
          <div data-reveal>
            <p className={styles.eyebrow}>Why AskSocial</p>
            <h2 id="use-cases-title">Find what dashboards miss.</h2>
            <p className={styles.lead}>Move beyond mentions, sentiment and volume to the human context behind a conversation—even when it’s small.</p>
          </div>
          <div className={styles.features}>
            {FEATURES.map(([name, text], index) => (
              <article key={name} data-reveal style={{ "--i": index }}>
                <FeatureVignette index={index} />
                <h3>{name}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={`${styles.dark} ${styles.section}`} aria-labelledby="positioning-title">
          <div className={styles.container}>
            <div className={styles.positioning} data-reveal>
              <h2 id="positioning-title" className={styles.bandHeading}>Social is bigger than <em>social media.</em></h2>
              <p className={styles.lead}>People reveal what they think, fear, question and need across thousands of places online. AskSocial brings those fragmented signals together—then connects every insight to the evidence behind it.</p>
            </div>
            <ol className={styles.flow} data-reveal>
              {FLOW.map(([label, name, copy], index) => (
                <li key={name} style={{ "--i": index }}>
                  <div className={styles.flowCard} data-output={index === FLOW.length - 1 ? "" : undefined}>
                    <p className={styles.eyebrow}>{label}</p>
                    <h3>{name}</h3>
                    <p>{copy}</p>
                  </div>
                  {index < FLOW.length - 1 && <span className={styles.flowArrow} aria-hidden="true">→</span>}
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="how" className={`${styles.container} ${styles.section}`} aria-labelledby="how-title">
          <div data-reveal>
            <p className={styles.eyebrow}>How it works</p>
            <h2 id="how-title" className={styles.fullWidthHeading}>From the open web to actionable intelligence.</h2>
          </div>
          <ol className={styles.steps} data-reveal>
            {STEPS.map(([name, copy], index) => (
              <li key={name} style={{ "--i": index }}>
                <span className={styles.stepNumber} aria-hidden="true">{index + 1}</span>
                <div><h3>{name}</h3><p>{copy}</p></div>
              </li>
            ))}
          </ol>
          <aside className={styles.imports} data-reveal>
            <div>
              <h3>Already have research or social listening reports?</h3>
              <p>Bring them with you. AskSocial works your existing intelligence in alongside open-web evidence.</p>
            </div>
            <DemoRequestButton className={`${styles.button} ${styles.outline} ${styles.importButton}`} />
          </aside>
        </section>

        <section className={`${styles.container} ${styles.section} ${styles.timeline}`} aria-labelledby="timeline-title">
          <div data-reveal>
            <p className={styles.eyebrow}>Historical · Current · Emerging</p>
            <h2 id="timeline-title" className={styles.fullWidthHeading}>Understand what persists. Explore what changes.</h2>
          </div>
          <div className={styles.timelineCard}>
            <SignalLine />
            <ol className={styles.horizons}>
              {HORIZONS.map(([label, question, copy], index) => (
                <li key={label} data-reveal style={{ "--i": index }} data-horizon={label.toLowerCase()}>
                  <p className={styles.eyebrow}>{label}</p>
                  <h3>“{question}”</h3>
                  <p>{copy}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className={styles.cta} aria-labelledby="cta-title">
          <div className={`${styles.container} ${styles.ctaRow}`} data-reveal>
            <div>
              <h2 id="cta-title" className={styles.bandHeading}>Ask the internet.<br /><em>Understand the people behind it.</em></h2>
              <p className={styles.lead}>Turn fragmented online conversation into evidence-backed answers your team can act on.</p>
            </div>
            <DemoRequestButton className={`${styles.button} ${styles.creamButton}`} />
          </div>
        </section>
      </main>
      <footer className={styles.footer}>
        <div className={`${styles.container} ${styles.footerRow}`}>
          <div>
            <LandingWordmark />
            <p>AI-powered audience intelligence from the open web.</p>
          </div>
          <nav aria-label="Product">
            <h2>Product</h2>
            {productLinks.map(([name, href]) => <a key={href} href={href}>{name}</a>)}
            <DemoRequestButton arrow={false} />
          </nav>
        </div>
        <div className={`${styles.container} ${styles.copyright}`}>© {new Date().getUTCFullYear()} AskSocial</div>
      </footer>
    </DemoRequest>
  );
}
