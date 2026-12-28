import type { settingsAr } from "../domains/settings";

export const settingsStandard: Partial<Record<keyof typeof settingsAr, string>> = {
  "Saving...": "جارٍ الحفظ...",
  Loading: "جارٍ التحميل...",
  MemberRemovedSuccess: "تم إلغاء وصول عضو الفريق. وأُدرج تنظيف الحسابات الخارجية في قائمة الانتظار.",
  MemberRemoveFail: "تعذّرت إزالة العضو",
  LoadingTeam: "جارٍ تحميل الفريق...",
  Leads: "العملاء المحتملون",
  LoadingRoles: "جارٍ تحميل الأدوار...",
  RemoveMemberConfirm: "هل أنت متأكد من إزالة {0} من المؤسسة؟ سيفقد الوصول فورًا، ويجري تنظيف الحساب في الخلفية.",
  RoleUpdateFail: "تعذّر تحديث دور العضو",
  RoleUpdateFailed: "تعذّر تحديث الدور",
  AccountCreatedFail: "تعذّر إنشاء الحساب",
  AddTeamMemberDesc: "أنشئ حسابًا جديدًا لعضو الفريق، وسيصله بريد إلكتروني فيه رابط آمن لتعيين كلمة المرور الخاصة به.",
  Creating: "جارٍ الإنشاء...",
  ExistingUserNotice: "لدى هذا المستخدم حساب بالفعل. ستتم إضافته إلى المعرض مباشرة دون إنشاء حساب جديد.",
  EnableModuleToggle: "فعّل مفتاح الوحدة أعلاه لضبط إجراءات وعلامات تبويب محددة.",
  DeleteFail: "تعذّر الحذف",
  RuleAddFail: "تعذّرت إضافة الشرط",
  InstagramNotConnected: "غير مربوط. اربط حساب إنستغرام للأعمال لنشر المركبات على إنستغرام مباشرة.",
};
