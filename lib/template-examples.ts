/**
 * Ready-made WhatsApp templates for Man Cave Gaming Club. Picking one fills the
 * editor; it is then saved and submitted to Meta from the app like any other.
 * Offers are examples — edit them to match real promotions before submitting.
 */
export type TemplateExample = {
  key: string;
  label: string;
  name: string;
  meta_template_name: string;
  meta_category: "MARKETING" | "UTILITY";
  body: string;
  meta_param_mapping: string[];
};

const OPT_OUT = "\n\nReply STOP to stop receiving these messages.";

export const WHATSAPP_EXAMPLES: TemplateExample[] = [
  {
    key: "welcome",
    label: "Welcome new member",
    name: "Welcome new member",
    meta_template_name: "mancave_welcome",
    meta_category: "MARKETING",
    body: `Hi {{1}}, welcome to Man Cave Gaming Club! 🎮\n\nShow this message at the counter on your next visit and get 30 minutes of free play on any station. See you soon!${OPT_OUT}`,
    meta_param_mapping: ["first_name"],
  },
  {
    key: "weekend_offer",
    label: "Weekend offer",
    name: "Weekend offer",
    meta_template_name: "mancave_weekend_offer",
    meta_category: "MARKETING",
    body: `Hi {{1}}, this weekend at Man Cave Gaming Club: book any 2 hours and get the 3rd hour free! 🔥\n\nValid Friday to Sunday. Walk in or reply to this message to reserve your station.${OPT_OUT}`,
    meta_param_mapping: ["first_name"],
  },
  {
    key: "tournament",
    label: "Tournament announcement",
    name: "Tournament announcement",
    meta_template_name: "mancave_tournament",
    meta_category: "MARKETING",
    body: `Hey {{1}}, our next gaming tournament is coming to Man Cave! 🏆\n\nLimited spots and prizes for the top 3 players. Reply JOIN to reserve your spot before it fills up.${OPT_OUT}`,
    meta_param_mapping: ["first_name"],
  },
  {
    key: "new_games",
    label: "New games arrived",
    name: "New games arrived",
    meta_template_name: "mancave_new_games",
    meta_category: "MARKETING",
    body: `Hi {{1}}, new games just landed at Man Cave Gaming Club! 🎮\n\nCome and try the latest titles on our PS5 and PC stations this week.${OPT_OUT}`,
    meta_param_mapping: ["first_name"],
  },
  {
    key: "win_back",
    label: "We miss you (20% off)",
    name: "We miss you",
    meta_template_name: "mancave_we_miss_you",
    meta_category: "MARKETING",
    body: `Hi {{1}}, we haven't seen you at Man Cave in a while and we miss you! 👋\n\nCome back this week and get 20% off your next session. Just show this message at the counter.${OPT_OUT}`,
    meta_param_mapping: ["first_name"],
  },
];

/** "Weekend Offer!" → "weekend_offer" (Meta template name rules). */
export function toMetaName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 512);
}
