import { defineBilingualMessages } from "../defineBilingualMessages";

/** SCRUM-1171: labels for the ads performance permission in the role editor. */
const messages = defineBilingualMessages({
  Advertising: ["Advertising", "الإعلانات"],
  AdsPage: ["Ads", "الإعلانات"],
  AdsSettingsLink: ["Ad settings", "إعدادات الإعلانات"],
  AdsConnectionReady: ["Your ads are connected", "إعلاناتك موصولة"],
  AdsConnectionLoading: ["Checking your ads connection", "عم نتأكد من توصيل الإعلانات"],
  AdsConnectionFailed: ["We could not check the ads connection.", "ما قدرنا نتأكد من توصيل الإعلانات."],
  AdsSpending: ["Spent on ads", "انصرف على الإعلانات"],
  AdsSpendingPending: ["Spending has not arrived yet", "المصروف لسا ما وصل"],
  AdsSuggestions: ["Today's suggestions", "اقتراحات اليوم"],
  AdsSuggestionsPending: ["Suggestions start after the first figures arrive.", "الاقتراحات بتبلّش بس توصل أول أرقام."],
  AdsSuggestionsEmpty: ["No suggestions yet.", "لسا ما في اقتراحات."],
  AdsCampaigns: ["Campaigns", "الحملات"],
  AdsCampaignsPending: ["Campaigns appear here once the spending arrives from Facebook.", "الحملات بتبيّن هون بس يوصل المصروف من فيسبوك."],
  AdsCampaignsEmpty: ["No campaigns reported spending in this period.", "ما في حملات ظهر إلها مصروف بهالفترة."],
  AdsFiguresFailed: ["Meta figures could not be refreshed.", "ما قدرنا نحدّث الأرقام من ميتا."],
});

export const adsEn = messages.en;
export const adsAr = messages.ar;
