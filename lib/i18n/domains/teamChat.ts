import { defineBilingualMessages } from "../defineBilingualMessages";

/** Words the notifications page shares with the team chat page, which follows (SCRUM-1207). */
const teamChatMessages = defineBilingualMessages({
  TalkYesterday: ["Yesterday", "مبارح"],
  TalkComma: [", ", "، "],
});

export const teamChatEn = teamChatMessages.en;
export const teamChatAr = teamChatMessages.ar;
