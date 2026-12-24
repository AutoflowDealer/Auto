import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The search window (SCRUM-1207). It says only what the server really looks at: a car's
 * make and the start of its VIN, a customer's first or last name, and a deal's number.
 * A `_one`/`_two`/`_few`/`_other` family is read through `counted`.
 */
const searchMessages = defineBilingualMessages({
  FindButton: ["Search", "ابحث"],
  FindButtonFor: ["Search for {things}", "ابحث عن {things}"],
  FindNounCar: ["a car", "سيارة"],
  FindNounCustomer: ["a customer", "عميل"],
  FindNounDeal: ["a deal", "صفقة"],

  FindTitle: ["What are you looking for?", "شو بدك تلاقي؟"],
  FindTypeAny: ["Type a name or number", "اكتب اسم أو رقم"],
  FindTypeName: ["Type a name", "اكتب اسم"],
  FindTypeNumber: ["Type a number", "اكتب رقم"],

  // Before anything is typed: what can be found, and by what
  FindCar: ["A car", "سيارة"],
  FindCarBy: ["By its make, or by its VIN from the first character", "بماركتها، أو برقم الشاصي من أوله"],
  FindCustomer: ["A customer", "عميل"],
  FindCustomerAndLeads: ["A customer and their leads", "عميل واهتماماته"],
  FindCustomerBy: ["By first name or last name. Type one of them", "باسمه الأول أو اسم عيلته. اكتب واحد منهم"],
  FindDeal: ["A deal", "صفقة"],
  FindDealBy: ["By its exact number", "برقمها بالزبط"],
  FindKeys: [
    "{keys} opens the search from any page. The arrow keys move through the results.",
    "{keys} بتفتح البحث من أي صفحة، وبالأسهم بتتنقل بين النتائج.",
  ],

  // Too little to search with
  FindTwoLetters: ["Type at least two characters", "اكتب حرفين على الأقل"],
  FindNumberOnly: ["Type a deal number, such as {example}", "اكتب رقم الصفقة، مثل {example}"],

  // The line over the results
  FindSearching: ["Searching for “{words}”…", "عم ندوّر على «{words}»…"],
  FindBelowIs: ["Below is what we found earlier for “{words}”.", "اللي تحت لقيناه قبل شوي لما كتبت «{words}»."],
  FindCount_one: ["1 result for “{words}”", "نتيجة وحدة على «{words}»"],
  FindCount_two: ["2 results for “{words}”", "نتيجتين على «{words}»"],
  FindCount_few: ["{n} results for “{words}”", "{n} نتائج على «{words}»"],
  FindCount_other: ["{n} results for “{words}”", "{n} نتيجة على «{words}»"],
  FindCountMore: ["{found}. There may be more", "{found}. ممكن يكون في غيرهم"],
  FindNone: ["We found nothing for “{words}”", "ما لقينا شي على «{words}»"],

  // The groups
  FindDeals: ["Deals", "الصفقات"],
  FindCars: ["Cars", "السيارات"],
  FindCustomers: ["Customers", "العملاء"],
  FindLeads: ["Leads", "المهتمين"],
  FindDealCash: ["Cash deal", "صفقة كاش"],
  FindDealFinanced: ["Financed deal", "صفقة تمويل"],
  FindUpToFive: ["We show up to five here.", "منعرض هون لحد خمسة."],
  FindAllCars: ["Open the cars page", "افتح صفحة السيارات"],
  FindAllCustomers: ["Open the customers page", "افتح صفحة العملاء"],
  FindAllLeads: ["Open the leads page", "افتح صفحة المهتمين"],

  // Nothing found
  FindLookedAt: [
    "We only looked at {things}, so it may still be in the system.",
    "دوّرنا بس على {things}، فممكن يكون موجود بالنظام.",
  ],
  FindFieldMake: ["the car's make", "ماركة السيارة"],
  FindFieldVin: ["the start of the VIN", "أول رقم الشاصي"],
  FindFieldName: ["the customer's first and last name", "اسم العميل الأول واسم عيلته"],
  FindFieldDeal: ["the deal number", "رقم الصفقة"],
  FindSpelling: [
    "Try it the way it was written in the system, in Arabic or English.",
    "جرّب تكتب الاسم مثل ما هو مكتوب بالنظام، عربي أو إنجليزي.",
  ],
  FindRestShort: ["For anything but a deal number, type at least two characters.", "إذا بدك إشي غير رقم صفقة، اكتب حرفين على الأقل."],
  FindModelElsewhere: ["Only have the model? Search on the cars page", "معك الموديل بس؟ دوّر بصفحة السيارات"],
  FindPhoneElsewhere: ["Only have the phone number? Search on the customers page", "معك رقم التلفون بس؟ دوّر بصفحة العملاء"],

  // Failed
  FindFailed: ["We could not search just now", "ما قدرنا ندوّر هلأ"],
  FindFailedNote: [
    "This does not mean it is not there. What you typed is still in the box.",
    "هاد مش معناه إنه مش موجود. اللي كتبته لسا بالخانة.",
  ],
});

export const searchEn = searchMessages.en;
export const searchAr = searchMessages.ar;
