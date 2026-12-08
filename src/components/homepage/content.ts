type Theme = {
  id: string;
  tag: string;
  name: string;
  color: "trust" | "autonomy" | "backlash" | "emerging";
  quotes: readonly [{ text: string; source: string }, { text: string; source: string }];
};

export const QUESTION = "What themes are driving confusion or concern?";
export const EXAMPLE_QUERY = "Why are parents hesitant to switch?";

export const THEMES = [
  { id: "safety", tag: "Trust", name: "Safety signals", color: "trust", quotes: [
    { text: "I'd use it more if I knew who checks the answers.", source: "Forum" },
    { text: "My first question was whether it's actually been tested.", source: "Community" },
  ] },
  { id: "choice", tag: "Autonomy", name: "Choice & control", color: "autonomy", quotes: [
    { text: "I just want to be able to turn it off when I don't need it.", source: "Social" },
    { text: "Feels like the decision was made for us.", source: "News comments" },
  ] },
  { id: "cost", tag: "Backlash", name: "Cost concerns", color: "backlash", quotes: [
    { text: "Nobody has said what this will cost once the trial ends.", source: "Forum" },
    { text: "Another subscription on top of what we already pay.", source: "Video comments" },
  ] },
  { id: "uses", tag: "Emerging", name: "New use cases", color: "emerging", quotes: [
    { text: "Turns out it's great for prepping questions before appointments.", source: "Community" },
    { text: "Our group started using it to translate forms.", source: "Blog" },
  ] },
] as const satisfies readonly Theme[];

export const FEATURES = [
  ["Ask naturally", "Ask the questions you actually want answered, in plain language, with room to follow your curiosity."],
  ["Search beyond social", "Signals across social platforms, forums, communities, news, blogs, video comments, advocacy sites and the wider open web."],
  ["Spot what’s emerging", "Surface new narratives, lived experiences, barriers and unmet needs before they become dominant themes."],
  ["Understand what it means", "Every insight links back to the real voices behind it, and to what it implies for your organization."],
] as const;

export const FLOW = [
  ["01 · Input", "Human experiences", "Questions, concerns, beliefs and stories in people’s own words."],
  ["02 · Proof", "Supporting evidence", "Themes clustered and traced back to sources you can open and check."],
  ["03 · Output", "Strategic answers", "Implications, opportunities and decisions, not just mention counts."],
] as const;

export const STEPS = [
  ["Discover", "Find relevant conversations and evidence across social platforms, communities, forums, news, blogs and video comments."],
  ["Understand", "AI identifies themes, experiences, motivations, barriers, concerns and emerging narratives."],
  ["Explore", "Ask follow-ups, compare perspectives and see what is changing."],
  ["Act", "Translate what people are saying into implications, opportunities and decisions."],
] as const;

export const HORIZONS = [
  ["Historical", "What have patients historically struggled with?", "Recurring barriers, experiences and unmet needs over time."],
  ["Current", "What are they saying now?", "The questions, concerns and perspectives shaping today’s conversation."],
  ["Emerging", "What new narrative is forming?", "Early signals and changing beliefs before they go mainstream."],
] as const;

export const APPROVED_CUSTOMER_LOGOS: readonly { name: string; src: string }[] = [];
