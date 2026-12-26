// Append only. The numbers also index the versioned server catalog.
export const equipment = [
  ["Airbags", "وسائد هوائية"],
  ["Air conditioning", "مكيّف"],
  ["Power seats", "تحكم كهربائي بالمقاعد"],
  ["Alarm", "نظام إنذار"],
  ["Steering wheel controls", "تحكم من المقود"],
  ["Heated steering wheel", "تدفئة المقود"],
  ["Seat memory", "ذاكرة المقاعد"],
  ["Power windows", "زجاج كهربائي"],
  ["Central locking", "قفل مركزي"],
  ["Heated seats", "تدفئة المقاعد"],
  ["USB or AUX", "مدخل AUX أو USB"],
  ["Leather seats", "مقاعد جلد"],
  ["Sunroof", "فتحة سقف"],
  ["Panoramic roof", "سقف بانورامي"],
  ["Power folding mirrors", "مرايا تطوى كهربائيًا"],
  ["Daytime running lights", "إضاءة نهارية"],
  ["Xenon lights", "إضاءة زينون"],
  ["Alloy wheels", "جنوط ألمنيوم"],
  ["LED lights", "إضاءة LED"],
  ["Front sensors", "حساسات أمامية"],
  ["Rear sensors", "حساسات خلفية"],
  ["Sport package", "حزمة رياضية"],
  ["Keyless entry", "دخول بدون مفتاح"],
  ["Bluetooth", "بلوتوث"],
  ["Touchscreen", "شاشة لمس"],
  ["Sport suspension", "نظام تعليق رياضي"],
  ["Head-up display", "عرض على الزجاج الأمامي HUD"],
  ["Media display", "شاشة وسائط"],
  ["Forward collision warning", "تنبيه الاصطدام الأمامي"],
  ["ABS", "مانع انغلاق المكابح ABS"],
  ["Blind spot warning", "تنبيه النقطة العمياء"],
  ["Automatic locking", "قفل تلقائي"],
  ["Lane departure warning", "تنبيه مغادرة المسار"],
  ["Rear camera", "كاميرا خلفية"],
  ["Apple CarPlay", "Apple CarPlay"],
  ["Tyre pressure monitoring", "مراقبة ضغط الإطارات"],
  ["Traction control", "التحكم بالجر"],
  ["Android Auto", "Android Auto"],
  ["Differential lock", "قفل الدفرنس"],
  ["Cruise control", "مثبّت سرعة"],
  ["Voice control", "تحكم صوتي"],
  ["Radar", "رادار"],
  ["Navigation", "ملاحة وخرائط"],
  ["Seats", "عدد الركاب"],
  ["Engine size (cc)", "سعة المحرك (سم³)"],
  ["Battery (kWh)", "سعة البطارية (ك.و.س)"],
  ["Range (km)", "المدى (كم)"],
  ["Plate number", "رقم اللوحة"],
] as const;

export interface FieldChoice {
  code: number;
  value: string;
}

export interface CarGuess {
  make?: string;
  model?: string;
  year?: number;
  trim?: string;
  vin?: string;
  color?: string;
  fuelType?: string;
  transmission?: string;
  fields: FieldChoice[];
}
export interface CarVersion {
  market: "CN" | "US";
  trim: string;
  fuelType: string;
  transmission: string;
  facts: FieldChoice[];
  standard: number[];
  optional: number[];
  listed: number[];
}
export type DraftItems = Array<
  FieldChoice & { name: string; existing: boolean }
>;
