import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The printed papers (SCRUM-1207): quote, sale contract, receipt and the quick price sheet.
 * `Paper*` is printed and goes to a customer, so its Arabic is standard. `Contract*` is on the
 * screen around the contract, in the app's own voice; [brackets] mark the coloured words.
 */
const printMessages = defineBilingualMessages({
  // On more than one paper
  PaperDate: ["Date", "التاريخ"],
  PaperPhone: ["Phone", "الهاتف"],
  PaperName: ["Name", "الاسم"],
  PaperVehicle: ["Vehicle", "المركبة"],
  PaperVin: ["Chassis number", "رقم الهيكل"],
  PaperYear: ["Year", "سنة الصنع"],
  PaperFuel: ["Fuel", "الوقود"],
  PaperStamp: ["Stamp and signature", "الختم والتوقيع"],

  // Sale contract
  PaperContractTitle: ["Vehicle sale contract", "عقد بيع مركبة"],
  PaperSeller: ["First party: the seller", "الطرف الأول: البائع"],
  PaperSalesperson: ["Sales representative", "مندوب المبيعات"],
  PaperBuyer: ["Second party: the buyer", "الطرف الثاني: المشتري"],
  PaperNationalId: ["National ID", "الرقم الوطني"],
  PaperAddress: ["Address", "العنوان"],
  PaperEmail: ["Email", "البريد الإلكتروني"],
  PaperSoldVehicle: ["The vehicle", "المركبة المبيعة"],
  PaperMakeModel: ["Make and model", "الصانع والطراز"],
  PaperColour: ["Colour", "اللون"],
  PaperOdometer: ["Odometer", "قراءة العداد"],
  PaperKm: ["km", "كم"],
  PaperPayment: ["Price and payment", "الثمن وطريقة السداد"],
  PaperTaxes: ["Taxes", "الضرائب"],
  PaperConfirm: ["Both parties confirm", "أقرّ الطرفان بما يلي"],
  PaperTermCondition: [
    "The buyer has inspected the vehicle and accepts it in its present condition at the time of signing.",
    "عاين المشتري المركبة وقبلها بحالتها الراهنة وقت التوقيع.",
  ],
  PaperTermWarranty: [
    "The seller gives no guarantee or warranty for the vehicle, expressed or implied, other than what this contract states.",
    "لا يقدّم البائع أي ضمان أو كفالة للمركبة، صراحةً أو ضمناً، عدا ما ورد في هذا العقد.",
  ],
  PaperTermOdometer: [
    "To the best of the seller's knowledge, the odometer reading above is the actual distance the vehicle has covered.",
    "قراءة العداد المذكورة أعلاه هي، في حدود علم البائع، المسافة الفعلية التي قطعتها المركبة.",
  ],
  PaperTermTransfer: [
    "Both parties will complete the transfer of ownership at the licensing department.",
    "يتعهد الطرفان بإتمام نقل الملكية لدى دائرة الترخيص.",
  ],
  PaperSellerSign: ["Seller, signature and stamp", "توقيع البائع وختمه"],
  PaperBuyerSign: ["Buyer:", "توقيع المشتري:"],

  // Quote
  PaperQuoteTitle: ["Vehicle quote", "عرض سعر مركبة"],
  PaperQuoteTo: ["To: {name}", "السادة: {name} المحترمين"],
  PaperGreeting: ["Greetings. We are pleased to offer you the following:", "تحية طيبة وبعد، يسرّنا أن نقدّم لكم العرض التالي:"],
  PaperVehicles: ["The vehicles", "المركبات"],
  PaperCondition: ["Condition", "الحالة"],
  PaperNew: ["New", "جديدة"],
  PaperUsed: ["Used", "مستعملة"],
  PaperVinPending: ["Not recorded yet", "لم يُسجَّل بعد"],
  PaperAdditions: ["Additions and features", "الإضافات والمواصفات"],
  PaperPrice: ["Price", "السعر"],
  PaperTotal: ["Total price", "السعر الإجمالي"],
  PaperFinanced: ["Amount financed", "المبلغ المموَّل"],
  PaperNotStated: ["Not stated", "غير محدد"],
  PaperRegards: ["With best regards,", "وتفضلوا بقبول فائق الاحترام."],

  // Quick price sheet of a lead
  PaperEstimateTitle: ["Price estimate", "سعر تقديري"],
  PaperPreparedFor: ["Prepared for", "مُعدّ للسيد/ة"],
  PaperAsking: ["Asking price", "السعر المعروض"],
  PaperEstimateNote: [
    "This estimate is valid for 7 days. Taxes and fees are estimates and open to final negotiation. It is not a formal quote and does not reserve the vehicle.",
    "هذا سعر تقديري سارٍ لمدة 7 أيام، والضرائب والرسوم فيه تقديرية وقابلة للتفاوض النهائي. وهو ليس عرض سعر رسمياً ولا يحجز المركبة.",
  ],
  PriceSheetNeedsPrice: ["A price sheet needs a car with a price.", "ورقة السعر بدها سيارة إلها سعر."],

  // Receipt
  PaperReceiptTitle: ["Receipt voucher", "سند قبض"],
  PaperReceiptNumber: ["Receipt no.", "رقم السند"],
  PaperReceivedFrom: ["Received from", "استلمنا من السيد/ة"],
  PaperAmount: ["The amount of", "مبلغاً قدره"],
  PaperInWords: ["{words} only", "فقط {words} لا غير"],
  PaperFor: ["For", "وذلك عن"],
  PaperReceiverSign: ["Received by", "توقيع المستلم"],
  PaperReturned: ["Returned", "مُستردّ"],
  PaperCancelled: ["Cancelled", "ملغى"],

  // The screen around the contract
  ContractTitle: ["Sale contract", "عقد البيع"],
  ContractNote: ["Print two copies: yours and the customer's", "اطبع نسختين: إلك وللعميل"],
  ContractPrint: ["Print the contract", "اطبع العقد"],
  ContractLoading: ["Getting the contract ready", "عم نجهّز العقد"],
  ContractNotYet: ["Cannot print yet", "ما بينطبع لسا"],
  ContractCannot: ["Cannot be printed", "ما بينطبع"],
  ContractPending: ["The sale [is not complete yet]", "البيع [لسا ما اكتمل]"],
  ContractPendingNote: [
    "The contract shows final amounts, so it waits until the sale is complete. We never print one with figures missing.",
    "العقد فيه مبالغ نهائية، فما بيطلع قبل ما يكتمل البيع. ما بنطبع عقد بأرقام ناقصة.",
  ],
  ContractCancelled: ["This sale [was cancelled]", "هالبيع [انلغى]"],
  ContractCancelledNote: [
    "A cancelled sale has no final amounts, so there is no contract to print.",
    "البيع الملغي ما إله مبالغ نهائية، فما في عقد ينطبع.",
  ],
  ContractFigures: ["The figures of this sale [need a check]", "أرقام هالبيع [بدها مراجعة]"],
  ContractFiguresNote: [
    "What is recorded is incomplete or does not match, so none of it is printed. Ask the accountant to review the sale.",
    "المسجّل ناقص أو ما بيطابق بعضه، فما بنطبع منه إشي. اطلب من المحاسب يراجع البيع.",
  ],
  ContractParties: ["The car or the customer [is missing]", "السيارة أو العميل [ناقص]"],
  ContractPartiesNote: [
    "A contract names both, and one of them is no longer on record. Ask the manager to check the sale.",
    "العقد بيذكر الاثنين، وواحد منهم ما عاد مسجّل. اطلب من المدير يراجع البيع.",
  ],
  ContractFailed: ["The contract [could not be loaded]", "العقد [ما قدرنا نجيبه]"],
  ContractFailedNote: ["Nothing is printed until its figures are here.", "ما بينطبع إشي قبل ما توصل أرقامه."],
  ContractGone: ["This sale [is not here]", "هالبيع [مش موجود]"],
  ContractGoneNote: ["It may have been deleted, or the link is not right.", "ممكن انحذف، أو الرابط مش صحيح."],
  ContractNoAccess: ["Sale contracts [are not open to you]", "عقود البيع [مش مفتوحة إلك]"],
  ContractNoAccessNote: [
    "They are for people who may see sales. The manager can open them for you from the team's permissions.",
    "هاي للي معه صلاحية يشوف المبيعات. المدير بيقدر يفتحلك ياها من صلاحيات الفريق.",
  ],
});

export const printsEn = printMessages.en;
export const printsAr = printMessages.ar;
