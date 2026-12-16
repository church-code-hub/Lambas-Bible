const translations = globalThis.LAMBAS_TEST_TRANSLATIONS;

const backendMsgMap = {
  "إجراء غير معروف": { ar: "إجراء غير معروف", en: "Unknown action" },
  "الخادم مشغول حالياً، يرجى المحاولة بعد قليل.": {
    ar: "الخادم مشغول حالياً، يرجى المحاولة بعد قليل.",
    en: "Server is busy, please try again shortly.",
  },
  "طلب غير صالح": { ar: "طلب غير صالح", en: "Invalid request" },
  "❌ كلمة المرور غير صحيحة": {
    ar: "❌ كلمة المرور غير صحيحة",
    en: "❌ Incorrect password",
  },
  "⚠️ بريد إلكتروني غير صالح": {
    ar: "⚠️ بريد إلكتروني غير صالح",
    en: "⚠️ Invalid email",
  },
  "⚠️ هذا الخادم مسجل بالفعل": {
    ar: "⚠️ هذا الخادم مسجل بالفعل",
    en: "⚠️ This admin is already registered",
  },
  "✅ تم إضافة الخادم بنجاح": {
    ar: "✅ تم إضافة الخادم بنجاح",
    en: "✅ Admin added successfully",
  },
  "❌ لم يتم العثور على الخادم": {
    ar: "❌ لم يتم العثور على الخادم",
    en: "❌ Admin not found",
  },
  "✅ تم حذف الخادم بنجاح": {
    ar: "✅ تم حذف الخادم بنجاح",
    en: "✅ Admin deleted successfully",
  },
  "✅ تم تحديث اسم الخادم بنجاح": {
    ar: "✅ تم تحديث اسم الخادم بنجاح",
    en: "✅ Admin name updated successfully",
  },
  "✅ تم حفظ الإعدادات بنجاح": {
    ar: "✅ تم حفظ الإعدادات بنجاح",
    en: "✅ Settings saved successfully",
  },
  "الحساب غير مصرح له!": {
    ar: "الحساب غير مصرح له!",
    en: "Account not authorized!",
  },
  "كود غير صالح!": { ar: "كود غير صالح!", en: "Invalid code!" },
  "كود غير مسجل!": { ar: "كود غير مسجل!", en: "Unregistered code!" },
  "مسجّل حضور وانصراف!": {
    ar: "مسجّل حضور وانصراف!",
    en: "Checked in & out already!",
  },
  "تم تسجيل الانصراف!": {
    ar: "تم تسجيل الانصراف!",
    en: "Checked out successfully!",
  },
  "مسجّل حضور بالفعل!": {
    ar: "مسجّل حضور بالفعل!",
    en: "Already checked in!",
  },
  "النظام مغلق الآن!": {
    ar: "النظام مغلق الآن!",
    en: "System is closed now!",
  },
  "تم الحضور - متأخر": {
    ar: "تم الحضور - متأخر",
    en: "Attendance recorded - Late",
  },
  "تم تسجيل الحضور بنجاح!": {
    ar: "تم تسجيل الحضور بنجاح!",
    en: "Attendance recorded successfully!",
  },
  "لا تملك صلاحية لتسجيل الحضور.": {
    ar: "لا تملك صلاحية لتسجيل الحضور.",
    en: "You are not authorized to record attendance.",
  },
  "يرجى مسح كارت صحيح.": {
    ar: "يرجى مسح كارت صحيح.",
    en: "Please scan a valid card.",
  },
  "الرقم غير مسجل بالقاعدة.": {
    ar: "الرقم غير مسجل بالقاعدة.",
    en: "This ID is not in the roster.",
  },
  "تم رصد حضور وانصراف مسبقاً اليوم.": {
    ar: "تم رصد حضور وانصراف مسبقاً اليوم.",
    en: "Check-in and check-out are already recorded for today.",
  },
  "تم تسجيل الحضور اليوم.": {
    ar: "تم تسجيل الحضور اليوم.",
    en: "Check-in is already recorded for today.",
  },
  "يستقبل التسجيل في المواعيد الرسمية فقط.": {
    ar: "يستقبل التسجيل في المواعيد الرسمية فقط.",
    en: "Attendance is closed outside the scheduled hours.",
  },
  "🎯 في الموعد المحدد": { ar: "🎯 في الموعد المحدد", en: "🎯 On time" },
  "لا يوجد مخدوم مسجل بهذا الاسم.": {
    ar: "لا يوجد مخدوم مسجل بهذا الاسم.",
    en: "No attendee matches that name.",
  },
  "يوجد مخدوم مسجل بهذا الاسم بالفعل.": {
    ar: "يوجد مخدوم مسجل بهذا الاسم بالفعل.",
    en: "An attendee with this name is already registered.",
  },
  "شيت Roster غير موجود.": {
    ar: "شيت Roster غير موجود.",
    en: "The Roster sheet is missing.",
  },
  "الحساب غير مصرح له باستخدام النظام.": {
    ar: "الحساب غير مصرح له باستخدام النظام.",
    en: "This account is not authorized to use the system.",
  },
  "يرجى تسجيل الدخول مجدداً.": {
    ar: "يرجى تسجيل الدخول مجدداً.",
    en: "Please sign in again.",
  },
  "تعذر التحقق من تسجيل الدخول. سجّل الدخول مجدداً.": {
    ar: "تعذر التحقق من تسجيل الدخول. سجّل الدخول مجدداً.",
    en: "Sign-in verification failed. Please sign in again.",
  },
  "تعذر إتمام الطلب. حاول مرة أخرى.": {
    ar: "تعذر إتمام الطلب. حاول مرة أخرى.",
    en: "The request could not be completed. Please try again.",
  },
  "يرجى إدخال مواعيد صحيحة.": {
    ar: "يرجى إدخال مواعيد صحيحة.",
    en: "Enter valid meeting times.",
  },
  "تحقق من مدة السماح واختر يوماً واحداً على الأقل.": {
    ar: "تحقق من مدة السماح واختر يوماً واحداً على الأقل.",
    en: "Check the grace period and select at least one allowed day.",
  },
  "يرجى إدخال اسم المخدوم.": {
    ar: "يرجى إدخال اسم المخدوم.",
    en: "Enter the attendee's name.",
  },
  "يجب ألا يتجاوز الاسم 120 حرفاً.": {
    ar: "يجب ألا يتجاوز الاسم 120 حرفاً.",
    en: "The name must be 120 characters or fewer.",
  },
  "يجب أن تتكون كلمة المرور الجديدة من 8 أرقام على الأقل.": {
    ar: "يجب أن تتكون كلمة المرور الجديدة من 8 أرقام على الأقل.",
    en: "The new password must contain at least 8 digits.",
  },
  "يجب أن تتكون كلمة المرور من أرقام فقط.": {
    ar: "يجب أن تتكون كلمة المرور من أرقام فقط.",
    en: "Password must contain digits only.",
  },
  "يرجى إدخال اسم لا يتجاوز 100 حرف.": {
    ar: "يرجى إدخال اسم لا يتجاوز 100 حرف.",
    en: "Enter a name of 100 characters or fewer.",
  },
  "معرّف البطاقة غير صالح.": {
    ar: "معرّف البطاقة غير صالح.",
    en: "Invalid card ID.",
  },
  "لم يتم العثور على البطاقة في سجل المخدومين.": {
    ar: "لم يتم العثور على البطاقة في سجل المخدومين.",
    en: "Card was not found in the roster.",
  },
  "وقت الانصراف: ": { ar: "وقت الانصراف: ", en: "Checkout time: " },
  "خطأ في إعداد النظام": {
    ar: "خطأ في إعداد النظام",
    en: "System configuration error",
  },
  "تحقق من وجود شيت Roster وCheck-in & Check-out.": {
    ar: "تحقق من وجود شيت Roster وCheck-in & Check-out.",
    en: "Make sure the Roster and Check-in & Check-out sheets exist.",
  },
  "تعذر إتمام تسجيل الحضور. حاول مرة أخرى.": {
    ar: "تعذر إتمام تسجيل الحضور. حاول مرة أخرى.",
    en: "Attendance could not be recorded. Please try again.",
  },
  "خاصية QR_SECRET_KEY غير مضبوطة في Script Properties في Apps Script.": {
    ar: "خاصية QR_SECRET_KEY غير مضبوطة في Script Properties في Apps Script.",
    en: "The QR_SECRET_KEY Script Property is missing from the Apps Script project.",
  },
  "تعذر نقل البطاقة. تحقق من صلاحيات Drive وحاول مجدداً.": {
    ar: "تعذر نقل البطاقة. تحقق من صلاحيات Drive وحاول مجدداً.",
    en: "Could not move the card. Check Drive permissions and try again.",
  },
  "طلب غير صالح": { ar: "طلب غير صالح", en: "Invalid request" },
  "إجراء غير معروف": { ar: "إجراء غير معروف", en: "Unknown action" },
  خطأ: { ar: "خطأ", en: "Error" },
  "إجراء غير معروف": { ar: "إجراء غير معروف", en: "Unknown action" },
  "❌ كلمة المرور غير صحيحة": {
    ar: "❌ كلمة المرور غير صحيحة",
    en: "❌ Incorrect password",
  },
  "⚠️ بريد إلكتروني غير صالح": {
    ar: "⚠️ بريد إلكتروني غير صالح",
    en: "⚠️ Invalid email",
  },
  "⚠️ هذا الخادم مسجل بالفعل": {
    ar: "⚠️ هذا الخادم مسجل بالفعل",
    en: "⚠️ This admin is already registered",
  },
  "✅ تم إضافة الخادم بنجاح": {
    ar: "✅ تم إضافة الخادم بنجاح",
    en: "✅ Admin added successfully",
  },
  "شيت Admins غير موجود": {
    ar: "شيت Admins غير موجود",
    en: "The Admins sheet is missing.",
  },
  "❌ لم يتم العثور على الخادم": {
    ar: "❌ لم يتم العثور على الخادم",
    en: "❌ Admin not found",
  },
  "✅ تم حذف الخادم بنجاح": {
    ar: "✅ تم حذف الخادم بنجاح",
    en: "✅ Admin deleted successfully",
  },
  "✅ تم تحديث اسم الخادم بنجاح": {
    ar: "✅ تم تحديث اسم الخادم بنجاح",
    en: "✅ Admin name updated successfully",
  },
  "✅ تم حفظ الإعدادات بنجاح": {
    ar: "✅ تم حفظ الإعدادات بنجاح",
    en: "✅ Settings saved successfully",
  },
};

const uiMessages = {
  "Please enter a name": { ar: "يرجى إدخال الاسم", en: "Please enter a name" },
  "⚠️ Please enter a name": {
    ar: "⚠️ يرجى إدخال الاسم",
    en: "⚠️ Please enter a name",
  },
  "❌ No matching results found": {
    ar: "❌ لم يتم العثور على نتائج مطابقة",
    en: "❌ No matching results found",
  },
  "❌ Error during search": {
    ar: "❌ حدث خطأ أثناء البحث",
    en: "❌ Error during search",
  },
  "⚠️ Please enter a servant name": {
    ar: "⚠️ يرجى إدخال اسم المخدوم",
    en: "⚠️ Please enter an attendee name",
  },
  "❌ Search error": { ar: "❌ حدث خطأ أثناء البحث", en: "❌ Search error" },
  "💾 Image downloaded successfully": {
    ar: "💾 تم تنزيل الصورة بنجاح",
    en: "💾 Image downloaded successfully",
  },
  "✅ Shared successfully": {
    ar: "✅ تمت المشاركة بنجاح",
    en: "✅ Shared successfully",
  },
  "⚠️ Link unavailable": {
    ar: "⚠️ الرابط غير متاح",
    en: "⚠️ Link unavailable",
  },
  "Please enter servant name": {
    ar: "يرجى إدخال اسم المخدوم",
    en: "Please enter an attendee name",
  },
  "🎉 Servant created successfully!": {
    ar: "🎉 تمت إضافة المخدوم بنجاح",
    en: "🎉 Attendee created successfully",
  },
  "Server connection error": {
    ar: "تعذر الاتصال بالخادم",
    en: "Could not connect to the server",
  },
  "Please enter password": {
    ar: "يرجى إدخال كلمة المرور",
    en: "Please enter the password",
  },
  "❌ Incorrect password": {
    ar: "❌ كلمة المرور غير صحيحة",
    en: "❌ Incorrect password",
  },
  "Verification error": {
    ar: "تعذر التحقق من البيانات",
    en: "Could not verify the request",
  },
  "Please enter name": { ar: "يرجى إدخال الاسم", en: "Please enter a name" },
  "Update failed": { ar: "تعذر التحديث", en: "Update failed" },
  "Connection error": { ar: "تعذر الاتصال بالخادم", en: "Connection error" },
  "Please enter email": {
    ar: "يرجى إدخال البريد الإلكتروني",
    en: "Please enter an email",
  },
  Failed: { ar: "فشلت العملية", en: "The operation failed" },
  Error: { ar: "حدث خطأ", en: "An error occurred" },
  "⚠️ No new password entered": {
    ar: "⚠️ لم يتم إدخال كلمة مرور جديدة",
    en: "⚠️ Enter a new password first",
  },
  "✅ Password changed successfully": {
    ar: "✅ تم تغيير كلمة المرور بنجاح",
    en: "✅ Password changed successfully",
  },
  "Preparing image for sharing...": {
    ar: "جارٍ تجهيز الصورة للمشاركة...",
    en: "Preparing image for sharing...",
  },
  "Registering & generating card...": {
    ar: "جارٍ تسجيل المخدوم وإنشاء البطاقة...",
    en: "Registering attendee and generating card...",
  },
  "Generating the servant card...": {
    ar: "جارٍ إنشاء بطاقة المخدوم...",
    en: "Generating the servant card...",
  },
  "Checking your saved sign-in...": {
    ar: "جارٍ التحقق من تسجيل الدخول المحفوظ...",
    en: "Checking your saved sign-in...",
  },
  "Restoring your saved sign-in...": {
    ar: "جارٍ استعادة تسجيل الدخول المحفوظ...",
    en: "Restoring your saved sign-in...",
  },
  "Verifying your Google account...": {
    ar: "جارٍ التحقق من حساب Google...",
    en: "Verifying your Google account...",
  },
  "Loading current attendance...": {
    ar: "جارٍ تحميل الحضور الحالي...",
    en: "Loading current attendance...",
  },
  "Recording attendance check-out...": {
    ar: "جارٍ تسجيل الانصراف...",
    en: "Recording attendance check-out...",
  },
  "Cancelling attendance check-in...": {
    ar: "جارٍ إلغاء تسجيل الحضور...",
    en: "Cancelling attendance check-in...",
  },
  "Verifying...": { ar: "جارٍ التحقق...", en: "Verifying..." },
  "Updating...": { ar: "جارٍ التحديث...", en: "Updating..." },
  "Adding...": { ar: "جارٍ الإضافة...", en: "Adding..." },
  "Deleting...": { ar: "جارٍ الحذف...", en: "Deleting..." },
  "Saving...": { ar: "جارٍ الحفظ...", en: "Saving..." },
  "Saving schedule...": {
    ar: "جارٍ حفظ المواعيد...",
    en: "Saving schedule...",
  },
  "Invalid Code": { ar: "كود غير صالح", en: "Invalid code" },
  "Make sure to scan a valid card": {
    ar: "تأكد من مسح بطاقة صحيحة",
    en: "Make sure to scan a valid card",
  },
  "Connection Error": { ar: "خطأ في الاتصال", en: "Connection error" },
  "Failed to connect to server": {
    ar: "تعذر الاتصال بالخادم",
    en: "Failed to connect to the server",
  },
  "❌ Unauthorized account.": {
    ar: "❌ هذا الحساب غير مصرح له",
    en: "❌ This account is not authorized",
  },
  "Could not read Google account data": {
    ar: "تعذر قراءة بيانات حساب Google",
    en: "Could not read Google account data",
  },
  "❌ Sorry, email is not authorized.": {
    ar: "❌ هذا البريد الإلكتروني غير مصرح له",
    en: "❌ This email is not authorized",
  },
  "Email not listed in Admins: ": {
    ar: "هذا البريد غير موجود في قائمة Admins: ",
    en: "Email not listed in Admins: ",
  },
  "Sign-in token could not be verified. Check the Apps Script GOOGLE_CLIENT_ID property and redeploy the backend.":
    {
      ar: "تعذر التحقق من تسجيل الدخول. تحقق من خاصية GOOGLE_CLIENT_ID في Apps Script ثم أعد نشر الخادم.",
      en: "Sign-in token could not be verified. Check the Apps Script GOOGLE_CLIENT_ID property and redeploy the backend.",
    },
  "Sign-in check failed on the server. Verify the latest Apps Script deployment.":
    {
      ar: "فشل التحقق من تسجيل الدخول على الخادم. تحقق من نشر أحدث إصدار من Apps Script.",
      en: "Sign-in check failed on the server. Verify the latest Apps Script deployment.",
    },
  "Connection error.": { ar: "تعذر الاتصال بالخادم", en: "Connection error" },
  "Suggestions:": { ar: "اقتراحات:", en: "Suggestions:" },
  "No cards found": { ar: "لم يتم العثور على بطاقات", en: "No cards found" },
  "Are you sure you want to delete this admin?": {
    ar: "هل أنت متأكد من حذف هذا المشرف؟",
    en: "Are you sure you want to delete this admin?",
  },
  "Servant created successfully!": {
    ar: "تمت إضافة المخدوم بنجاح",
    en: "Attendee created successfully",
  },
  "Open Card in Drive": {
    ar: "فتح البطاقة في Google Drive",
    en: "Open card in Google Drive",
  },
  Owner: { ar: "المالك", en: "Owner" },
  Delete: { ar: "حذف", en: "Delete" },
  "QR Card: ": { ar: "بطاقة QR: ", en: "QR Card: " },
  "Church attendance card for ": {
    ar: "بطاقة حضور الكنيسة لـ ",
    en: "Church attendance card for ",
  },
  "Request failed": { ar: "فشل الطلب", en: "Request failed" },
  "duplicate attendee: ": {
    ar: "المخدوم مسجل بالفعل: ",
    en: "Attendee already exists: ",
  },
  "card generation failed": {
    ar: "تم تسجيل المخدوم، لكن تعذر إنشاء البطاقة.",
    en: "Attendee was saved, but card generation failed.",
  },
  "Application is not configured.": {
    ar: "لم يتم إعداد إعدادات التطبيق المحلية.",
    en: "Local app configuration is missing.",
  },
  "Google sign-in could not be loaded.": {
    ar: "تعذر تحميل تسجيل الدخول عبر Google.",
    en: "Google sign-in could not be loaded.",
  },
};

function translateText(text) {
  if (!text) return "";
  const delayMatch = text.match(/^مقدار التأخير: (.+)$/);
  if (delayMatch && currentLang === "en") {
    const durationMatch = delayMatch[1].match(
      /(?:(\d+)\s*ساعة(?:\s*و\s*(\d+)\s*دقيقة)?|(\d+)\s*دقيقة)/,
    );
    if (durationMatch) {
      const hours = Number(durationMatch[1] || 0);
      const minutes = Number(durationMatch[2] || durationMatch[3] || 0);
      const duration = [
        hours ? `${hours} ${hours === 1 ? "hour" : "hours"}` : "",
        minutes ? `${minutes} ${minutes === 1 ? "minute" : "minutes"}` : "",
      ]
        .filter(Boolean)
        .join(" and ");
      return `Delay: ${duration}`;
    }
  }
  if (backendMsgMap[text]) return backendMsgMap[text][currentLang] || text;
  if (uiMessages[text]) return uiMessages[text][currentLang] || text;
  if (translations[currentLang][text]) return translations[currentLang][text];
  for (const [source, translationsForMessage] of Object.entries(
    backendMsgMap,
  )) {
    if (text.startsWith(source)) {
      return (
        (translationsForMessage[currentLang] || source) +
        text.slice(source.length)
      );
    }
  }
  return text;
}
