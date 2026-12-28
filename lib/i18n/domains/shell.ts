import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The side bar, phone drawer, top bar and Settings page (SCRUM-1209). Menu names
 * have their own keys so the pages, reports and printed papers that share a word
 * such as "Vehicles" keep theirs.
 */
export const shellMessages = defineBilingualMessages({
  NavFindPage: ["Find a page", "ابحث عن صفحة"],
  NavMatches: ["Matching pages", "الصفحات المطابقة"],
  NavMoreMatches: ["First {shown} of {count}. Type more of the name.", "أول {shown} من {count}. اكتب أكثر من الاسم."],
  NavNoMatch: ["No page with this name.", "ما في صفحة بهالاسم."],

  NavHome: ["Dashboard", "الرئيسية"],
  NavLeads: ["Leads", "المهتمين"],
  NavSocialInbox: ["Social Inbox", "رسائل السوشال"],
  NavSales: ["Sales", "بيع جديد وعروض"],
  NavVehicles: ["Vehicles", "السيارات"],
  NavSourcing: ["Special Orders", "الطلبات الخاصة"],
  NavSuppliers: ["Suppliers", "الموردين"],
  NavExpenses: ["Expenses", "المصاريف"],
  NavTeam: ["Team", "الفريق"],

  ShellFeedback: ["Send Feedback", "ابعت ملاحظة"],
  ShellWhatsNew: ["What's New", "شو الجديد"],

  LanguageLoading: ["Loading Standard Arabic…", "عم نحمّل العربية الفصحى…"],
  LanguageFailed: ["We could not load Standard Arabic.", "ما قدرنا نحمّل العربية الفصحى."],
  LanguageRetry: ["Try again", "جرّب مرة ثانية"],

  SettingsQuestion: ["What do you want to change?", "شو بدك تغيّر؟"],
  BackToSettings: ["Settings", "الإعدادات"],
  SettingsDealership: ["The dealership", "المعرض"],
  SettingsSelling: ["Selling and finance", "البيع والتمويل"],
  SettingsCustomers: ["Customers", "العملاء"],
  SettingsOutside: ["Outside the system", "برّا النظام"],
  SettingsAccount: ["You and AutoFlow", "إنت وأوتوفلو"],

  /** A door says what is inside the page. It never states a value it has not read. */
  DoorGeneral: ["Dealership details", "معلومات المعرض"],
  DoorGeneralHint: ["Name, logo, currency, tax and approvals", "الاسم والشعار والعملة والضريبة والموافقات"],
  DoorBranchesHint: ["Each branch's address, phone and manager", "عنوان كل فرع وتلفونه ومديره"],
  DoorFinance: ["Finance companies", "شركات التمويل"],
  DoorFinanceHint: ["Rates, fees and required documents", "النسب والرسوم والأوراق المطلوبة"],
  DoorCommission: ["Sales commission", "عمولة البائعين"],
  DoorCommissionHint: ["How it is worked out, and the profit tiers", "كيف بتنحسب، وشرائح الربح"],
  DoorPipeline: ["Lead stages", "مراحل المهتمين"],
  DoorPipelineHint: ["Their names, colours and order", "أسماؤها وألوانها وترتيبها"],
  DoorLeadSources: ["Lead sources", "من وين بيجوا المهتمين"],
  DoorLeadSourcesHint: ["Where leads come from, and what work customers do", "من وين بيجي المهتم، وشو بيشتغل العميل"],
  DoorCustomFields: ["Extra fields", "خانات إضافية"],
  DoorCustomFieldsHint: ["Your own fields for cars, customers and leads", "خانات بتضيفها إنت للسيارات والعملاء والمهتمين"],
  DoorIntegrations: ["Instagram and Facebook", "إنستغرام وفيسبوك"],
  DoorIntegrationsHint: ["Connection, leads and automatic replies", "الربط والمهتمين والردود التلقائية"],
  DoorWebsite: ["Your website", "موقعك على الإنترنت"],
  DoorWebsiteHint: ["Address, design and what visitors see", "العنوان والشكل وشو بيشوف الزائر"],
  DoorMarketplace: ["AutoFlow dealer network", "شبكة معارض أوتوفلو"],
  DoorMarketplaceHint: ["Joining, your areas and your brands", "الاشتراك ومناطقك وماركاتك"],
  DoorBilling: ["Plan and billing", "الباقة والفواتير"],
  DoorBillingHint: ["Your plan, what you have used and upgrades", "باقتك، وقديش استعملت منها، والترقية"],
  DoorFeedback: ["What you told us", "ملاحظاتك إلنا"],
  DoorFeedbackHint: ["The notes you sent and our replies", "الملاحظات اللي بعتتها وردودنا عليها"],
});
