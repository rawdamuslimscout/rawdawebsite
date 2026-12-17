import { Prisma } from "@prisma/client";

/**
 * Errors of the registry, each with a stable code and an Arabic message a
 * non-technical admin can act on. The database rules raise RF_* codes (see the
 * 20261207120000_registry_org_core migration); toRegistryError() maps those,
 * and the partial unique indexes, to the same messages.
 */

const MESSAGES = {
  FORBIDDEN: "ليست لديك صلاحية لهذه العملية.",
  INVALID_INPUT: "بعض البيانات المدخلة غير صحيحة.",
  NOT_FOUND: "العنصر المطلوب غير موجود.",
  MEMBER_NOT_FOUND: "العضو غير موجود.",
  UNIT_NOT_FOUND: "الوحدة غير موجودة.",
  GROUP_NOT_FOUND: "المجموعة غير موجودة.",
  POSITION_NOT_FOUND: "المهمة غير موجودة.",
  MEMBERSHIP_NOT_FOUND: "فترة الانتساب غير موجودة.",
  ASSIGNMENT_NOT_FOUND: "التكليف غير موجود.",
  CODE_GENERATION_FAILED: "تعذّر توليد رقم عضو فريد. أعد المحاولة.",

  // Members and statuses
  MEMBER_MUST_START_ACTIVE: "يُسجَّل العضو الجديد بعضوية فعّالة، وأيّ تغيير لاحق يُسجَّل في سجلّ الحالات.",
  MEMBER_CODE_IMMUTABLE: "رقم العضو ثابت ولا يمكن تغييره.",
  STATUS_NEEDS_HISTORY: "تُغيَّر الحالة عبر سجلّ الحالات فقط.",
  STATUS_STALE: "تغيّرت حالة العضو للتوّ من قِبل شخص آخر. حدّث الصفحة ثم أعد المحاولة.",
  STATUS_UNCHANGED: "الحالة الجديدة مطابقة للحالة الحالية.",
  END_REASON_REQUIRED: "اختر سبب انتهاء العضوية.",
  MEMBER_HAS_CURRENT_PLACEMENT: "لا يمكن إنهاء العضوية والعضو ما زال منتسبًا إلى وحدة أو مكلّفًا بمهمة.",
  MEMBERSHIP_ENDED: "عضوية هذا الشخص منتهية. أعد تفعيلها أولًا.",

  // Placement
  ALREADY_IN_UNIT: "هذا العضو منتسب حاليًا إلى وحدة. استخدم النقل إلى وحدة أخرى.",
  NOT_IN_UNIT: "هذا العضو غير منتسب حاليًا إلى أيّ وحدة.",
  SAME_UNIT: "العضو منتسب أصلًا إلى هذه الوحدة.",
  GROUP_OF_ANOTHER_UNIT: "هذه المجموعة تابعة لوحدة أخرى غير وحدة العضو الحالية.",
  ALREADY_IN_GROUP: "العضو منتسب حاليًا إلى هذه المجموعة.",
  GROUP_ARCHIVED: "هذه المجموعة مؤرشفة ولا تقبل أعضاء جددًا.",
  GROUP_HAS_CURRENT_MEMBERS: "لا يمكن أرشفة مجموعة فيها أعضاء حاليون. أنهِ انتسابهم أولًا.",
  GROUP_NAME_TAKEN: "توجد مجموعة نشطة بهذا الاسم في الوحدة.",
  GROUP_UNIT_IMMUTABLE: "لا يمكن نقل مجموعة إلى وحدة أخرى.",
  STARTS_BEFORE_PARENT: "تاريخ البداية يسبق بداية الانتساب الذي يتبع له.",
  ENDS_AFTER_PARENT: "تاريخ النهاية يتجاوز نهاية الانتساب الذي يتبع له.",
  PARENT_NOT_CURRENT: "الانتساب الذي يتبع له منتهٍ.",
  HAS_CURRENT_DEPENDANTS: "أنهِ أولًا الانتسابات والتكاليف التابعة (بتاريخ لا يتجاوز تاريخ النهاية).",
  END_BEFORE_START: "تاريخ النهاية يسبق تاريخ البداية.",
  PERIOD_OVERLAP: "هذه الفترة تتداخل مع فترة انتساب أخرى مسجّلة للعضو.",
  ALREADY_ENDED: "هذه الفترة منتهية أصلًا.",
  FORMER_VIEW_NEEDS_END: "يُحدَّد اطّلاع الوحدة السابقة بعد انتهاء الانتساب فقط.",

  // Positions and appointments
  POSITION_LEVEL_ANCHOR: "مستوى المهمة لا يطابق الانتساب المختار.",
  NEEDS_GROUP_MEMBERSHIP: "مهمة على مستوى المجموعة تتطلّب انتسابًا حاليًا إلى تلك المجموعة.",
  NEEDS_UNIT_MEMBERSHIP: "مهمة على مستوى الوحدة تتطلّب انتسابًا حاليًا إلى تلك الوحدة.",
  ANCHOR_OF_ANOTHER_MEMBER: "الانتساب المختار يخصّ عضوًا آخر.",
  POSITION_OF_ANOTHER_UNIT: "هذه المهمة خاصة بوحدة أخرى.",
  POSITION_ARCHIVED: "هذه المهمة مؤرشفة.",
  MAX_HOLDERS: "بلغ عدد شاغلي هذه المهمة الحدّ الأقصى. أنهِ تكليفًا قائمًا أولًا.",
  DUPLICATE_ASSIGNMENT: "العضو مكلّف حاليًا بهذه المهمة نفسها.",
  POSITION_TITLE_TAKEN: "توجد مهمة نشطة بهذا الاسم.",
  POSITION_SYSTEM_PROTECTED: "هذه من المهامّ الأساسية: لا يمكن حذفها أو تغيير مستواها (يمكن تعديل اسمها).",
  POSITION_SCOPE_IMMUTABLE: "لا يمكن تغيير نطاق المهمة بعد إنشائها.",
  POSITION_IN_USE: "لهذه المهمة تكليفات مسجّلة، لذا لا تُحذف. يمكن أرشفتها.",
  UNIT_POSITION_LEVEL: "المهمة الخاصة بوحدة تكون على مستوى المجموعة أو الوحدة فقط.",

  // History
  HISTORY_IMMUTABLE: "السجلّ التاريخي لا يُحذف ولا يُعاد فتحه. صحّح بإضافة سجلّ جديد مع ذكر السبب.",
  APPEND_ONLY: "هذا السجلّ للإضافة فقط ولا يُعدَّل.",

  // Accounts and roles
  USER_NOT_FOUND: "الحساب غير موجود.",
  USER_INACTIVE: "هذا الحساب موقوف.",
  USERNAME_TAKEN: "اسم المستخدم مستعمل لحساب آخر.",
  MEMBER_HAS_ACCOUNT: "لهذا العضو حساب آخر مرتبط به.",
  USER_DELETE_FORBIDDEN: "لا تُحذف الحسابات حفاظًا على سجلّ العمليات. أوقف الحساب بدلًا من ذلك.",
  CANNOT_DEACTIVATE_SELF: "لا يمكنك إيقاف حسابك بنفسك.",
  ROLE_NOT_FOUND: "الدور غير موجود.",
  ROLE_KEY_TAKEN: "يوجد دور بهذا المعرّف.",
  ROLE_SYSTEM_PROTECTED: "هذا من الأدوار الأساسية: لا يُحذف ولا يتغيّر معرّفه أو نطاقه.",
  ROLE_ASSIGNMENT_NOT_FOUND: "منح الدور هذا غير موجود.",
  ROLE_ALREADY_GRANTED: "هذا الدور ممنوح لهذا الحساب في النطاق نفسه.",
  ROLE_ALREADY_REVOKED: "سُحب هذا الدور سابقًا.",
  ROLE_RETIRED: "هذا الدور لم يعد يُمنح: لا مهمّة في الفوج تقابله.",
  ROLE_SCOPE_NOT_ALLOWED: "لا يُمنح هذا الدور في هذا النطاق (مثلًا: دور قائد الوحدة يُمنح على وحدة).",
  LAST_SYSTEM_ADMIN: "لا يمكن إزالة آخر مدير للنظام. امنح الدور لشخص آخر أولًا.",
  UNKNOWN_PERMISSION: "صلاحية غير معروفة.",
  HEALTH_GRANT_REQUIRED: "الصلاحيات الصحية محميّة: منحها أو سحبها أو تعديل الأدوار التي تتضمّنها يتطلّب صلاحية «منح الأدوار الصحية».",
  PRIVILEGE_ESCALATION: "لا يمكنك منح صلاحية لا تملكها أنت على مستوى الفوج.",

  // Offices and their access (increment 12a)
  GROUP_OFFICES_NOT_USED: "مجموعات هذه المرحلة لها قائدها فقط، بلا أمناء.",
  OFFICE_OPTIONS_FIXED: "صلاحيات هذه المهمّة ثابتة ولا تُضبط هنا.",
  OFFICE_OPTION_NOT_YOURS: "لا يمكنك إعطاء صلاحية لا تملكها أنت: الاطّلاع على بيانات لا تطّلع عليها، أو أيّ صلاحية جديدة لمهمّة تتولّاها بنفسك.",
  OFFICE_OPTIONS_CHANGED: "عُدّلت هذه الصلاحيات للتوّ من حساب آخر. حدّث الصفحة ثم أعد المحاولة.",
  OFFICE_ACCESS_NONE: "لا صلاحيات تنتظر التأكيد لهذه المهمّة: ربّما أُكّدت، أو انتهت المهمّة، أو لا حساب فعّالًا للعضو.",

  // Passwords and one-time links
  PASSWORD_INVALID: "يجب أن تتكوّن كلمة المرور من 12 حرفًا على الأقل (يمكن أن تكون عدّة كلمات متتالية).",
  WRONG_PASSWORD: "كلمة المرور الحالية غير صحيحة.",
  LINK_INVALID: "هذا الرابط غير صالح، أو انتهت صلاحيته، أو استُخدم من قبل. اطلب رابطًا جديدًا من مسؤول الحسابات في الفوج.",
  LINK_NONE: "لا يوجد رابط فعّال لهذا الحساب.",
  LINK_CONFLICT: "أُصدر رابط آخر لهذا الحساب في اللحظة نفسها. حدّث الصفحة ثم أعد المحاولة.",

  // Profile sections
  ENTRY_NOT_FOUND: "هذا البند غير موجود.",
  ENTRY_REMOVED: "هذا البند محذوف من الملف، ويبقى للاطّلاع فقط.",
  ADDRESS_ALREADY_CURRENT: "للعضو عنوان حالي آخر. أضِف العنوان الجديد ليُغلَق السابق تلقائيًا.",
  NEW_ADDRESS_BEFORE_CURRENT: "تاريخ بدء السكن الجديد يسبق تاريخ بدء العنوان الحالي.",
  OPTION_INACTIVE: "هذا الخيار لم يعد معتمدًا. اختر خيارًا آخر.",
  REFERENCE_KEY_IMMUTABLE: "معرّف هذا الخيار ثابت ولا يمكن تغييره.",
  REMOVAL_NEEDS_TROOP_LEVEL: "حذف بند من ملفّ العضو يقوم به أمين السجلّ أو إدارة الفوج، مع ذكر السبب.",
  NATIONALITY_OTHER_REQUIRED: "اكتب اسم الجنسية عند اختيار «أخرى».",
  DETAILS_REQUIRED: "عند الإجابة بـ«نعم» اكتب التفاصيل.",

  // Scouting and leadership records (sections 6–8)
  PREVIOUS_TROOP_OTHER_REQUIRED: "اكتب اسم الفوج عند اختيار «فوج غير مذكور».",
  COURSE_NOT_FOUND: "الدورة غير موجودة.",
  STUDY_NOT_FOUND: "الدراسة غير موجودة.",
  COURSE_REQUIRED: "اختر دورة منعقدة مسجّلة، أو اختر الدورة من قائمة الدورات واكتب سنة انعقادها.",
  STUDY_REQUIRED: "اختر دراسة منعقدة مسجّلة، أو اختر الدراسة من قائمة الدراسات واكتب سنة انعقادها.",
  COURSE_TYPE_NOT_FOUND: "هذه الدورة غير موجودة في قائمة الدورات.",
  STUDY_TYPE_NOT_FOUND: "هذه الدراسة غير موجودة في قائمة الدراسات.",
  LIST_NAME_TAKEN: "هذا الاسم موجود في القائمة أصلًا (لا تُميَّز المسافات ولا حالة الأحرف).",
  LIST_EDIT_NEEDS_TROOP_LEVEL: "قائمتا الدورات والدراسات يحرّرهما أمين السجلّ أو أمين سرّ الفوج.",
  SESSION_YEAR_MISMATCH: "سنة الانعقاد هي سنة تاريخ البدء: صحّح السنة أو التاريخ.",
  SESSION_YEAR_REQUIRED: "اكتب سنة الانعقاد (أو تاريخ البدء، فتُؤخذ السنة منه).",
  STUDY_TRACK_REQUIRED: "اختر مستوى الدراسة الجديدة (مفوضية أو مفوضية عامة).",
  RANK_STAGE_MISMATCH: "لكلّ رتبة مرحلتها: المرحلة تُؤخذ من الرتبة المختارة.",
  ALREADY_IN_COURSE: "مشاركة العضو في هذه الدورة مسجّلة أصلًا.",
  ALREADY_IN_STUDY: "مشاركة العضو في هذه الدراسة مسجّلة أصلًا.",
  WOOD_BADGE_ALREADY_HELD: "هذه الشارة مسجّلة للعضو أصلًا.",
  STUDY_OF_ANOTHER_MEMBER: "الدراسة المختارة ليست من الدراسات المسجّلة لهذا العضو.",
  ALREADY_LISTED: "هذا الخيار مسجّل للعضو أصلًا. حدّث الصفحة ثم أعد المحاولة.",
  SHARED_EDIT_NEEDS_TROOP_LEVEL: "بيانات الدورة أو الدراسة مشتركة بين كلّ المشاركين فيها، ويعدّلها أمين السجلّ أو إدارة الفوج.",
  RECORD_REMOVAL_NEEDS_TROOP_LEVEL: "حذف بند من السجلّ الكشفي يقوم به أمين السجلّ أو إدارة الفوج، مع ذكر السبب.",

  // Completion and verification
  ALREADY_SUBMITTED: "أُرسل ملف هذا العضو للمراجعة من قبل.",
  NOT_SUBMITTED: "يُرسل ملف العضو للمراجعة أولًا، ثم يُتحقّق من أقسامه.",
  FOUR_EYES: "لا يمكنك التحقّق من قسم كنت آخر من عدّله: يراجعه شخص آخر.",
  REVIEW_STALE: "تغيّر هذا القسم بعد فتحك الصفحة. حدّث الصفحة وراجع التعديلات ثم أعد المحاولة.",
  SECTION_INCOMPLETE: "في هذا القسم حقول مطلوبة ناقصة: أكملها، أو سجّلها «غير معروف» أو «لا ينطبق»، قبل التحقّق منه.",
  NOTE_REQUIRED: "اكتب ما يجب تعديله في هذا القسم.",
  FIELD_HAS_VALUE: "لهذا الحقل قيمة مسجّلة: لا يُسجَّل «غير معروف» أو «لا ينطبق» إلا لحقل فارغ.",
  RESPONSE_NOT_ALLOWED: "هذا الحقل لا يقبل هذه الإجابة.",
  MEMBER_NOT_VERIFIED: "لا يُعتمد ملف العضو قبل التحقّق من كلّ أقسامه.",

  // Configurable profile (form builder)
  FIELD_VALUE_INVALID: "قيمة غير صالحة لهذا الحقل.",
  NO_DRAFT: "لا توجد مسودّة للاستمارة. ابدأ مسودّة جديدة أولًا.",
  DRAFT_EXISTS: "توجد مسودّة للاستمارة قيد التعديل. أكملها أو ألغها أولًا.",
  CONFIG_FROZEN: "الاستمارة المنشورة لا تُعدَّل: تُعدَّل المسودّة ثم تُنشر.",
  CONFIG_INVALID: "في المسودّة أخطاء تمنع نشرها. راجع قائمة المشكلات.",
  FIELD_KEY_TAKEN: "هذا المعرّف مستعمل لحقل آخر (ولو كان معطّلًا): اختر معرّفًا آخر.",
  CORE_FIELD_FIXED: "هذا حقل أساسي من الاستمارة الرسمية: يُغيَّر فيه الإلزام والإجابات الصريحة والشرح فقط.",
  CORE_SECTION_FIXED: "أقسام الاستمارة الرسمية ثابتة في هذه النسخة: تُضاف أقسام جديدة، ويُعدَّل ما أُضيف.",
  FIELD_LOCKED_REQUIRED: "هذا الحقل مطلوب دائمًا ولا يُجعل اختياريًا.",
  HEALTH_PINNED: "الحقول الصحية تبقى في قسم الوضع الصحي وبحساسية «صحية»، ولا تُغيَّر قيود الوصول إليها إلا بالصلاحيات الصحية.",
  SENSITIVITY_BELOW_FLOOR: "لا تُخفَّض حساسية الحقل عن حدّها الأدنى.",
  SENSITIVE_CONFIG_NEEDS_ROLES_MANAGE: "تغيير الوصول إلى الحقول المقيّدة أو الصحية أو حساسيّتها يقوم به من يدير الأدوار (مدير النظام).",
  OPTION_KEY_TAKEN: "يوجد خيار بهذا المعرّف في هذا الحقل.",
  CONDITION_INVALID: "شرط الإظهار غير صالح.",

  // Documents (increment 5a)
  DOCUMENT_NOT_FOUND: "الوثيقة غير موجودة.",
  DOCUMENT_CLASS_BELOW_FLOOR: "لا تُخفَّض سرّية الوثيقة عن الحدّ الأدنى لنوعها: وثائق الهوية «مقيّدة» على الأقل، والوثائق الطبية «صحية».",
  FILE_TYPE_NOT_ALLOWED: "يُقبل ملف PDF أو صورة JPEG أو PNG أو WebP فقط.",
  FILE_EMPTY: "الملف فارغ.",
  FILE_TOO_LARGE: "حجم الملف يتجاوز 10 ميغابايت.",
  FILE_CONTENT_MISMATCH: "محتوى الملف لا يطابق نوعه (مثلًا صورة باسم ملف PDF). احفظه بنوعه الصحيح ثم ارفعه من جديد.",
  DOCUMENT_DUPLICATE: "هذا الملف نفسه مرفوع لهذا العضو من قبل.",
  DOCUMENT_REPLACE_INVALID: "تُستبدَل وثيقة حالية من النوع نفسه فقط، وبسرّية لا تقلّ عنها.",
  UPLOAD_NOT_FOUND: "عملية الرفع هذه غير موجودة. أعد اختيار الملف وارفعه من جديد.",
  UPLOAD_USED: "سُجّلت هذه الوثيقة من قبل.",
  UPLOAD_EXPIRED: "انتهت مهلة الرفع. أعد اختيار الملف وارفعه من جديد.",
  UPLOAD_MISSING: "لم يصل الملف إلى التخزين. تحقّق من الاتصال ثم أعد المحاولة.",
  UPLOAD_SIZE_MISMATCH: "الملف الذي وصل يختلف عن الملف المختار. أعد المحاولة.",
  DOCUMENT_PURGED: "أُتلف ملف هذه الوثيقة، ويبقى سجلّها فقط.",
  DOCUMENT_REVIEWED: "رُوجعت هذه الوثيقة من قبل. حدّث الصفحة.",
  DOCUMENT_FOUR_EYES: "لا يتحقّق من الوثيقة من رفعها: يراجعها شخص آخر.",
  REJECTION_REASON_REQUIRED: "اكتب سبب رفض الوثيقة.",
  DOCUMENT_VERIFIED_KEPT: "الوثيقة الموثّقة لا تُسحب: ارفع نسخة أحدث تستبدلها.",
  DOCUMENT_RETAINED: "لا تُتلف هذه الوثيقة: يُتلف من الوثائق الطبية فقط ما مضى على انتهاء عضوية صاحبه سنتان.",

  // File fields and required documents (increment 5b)
  FILE_FIELD_NOT_FOUND: "هذا الحقل ليس حقل ملف في الاستمارة المعمول بها.",
  DOCUMENT_FIELD_MISMATCH: "تُرفع وثيقة الحقل بنوع وثائقه نفسه وبسرّية لا تقلّ عن حساسيته، والنسخة الأحدث تبقى للحقل نفسه.",
  FILE_FIELD_CATEGORY_REQUIRED: "اختر نوع الوثائق التي يُرفع بها هذا الحقل.",
  FILE_FIELD_CATEGORY_NOT_ALLOWED: "نوع الوثائق هذا لا يُستعمل هنا: الوثائق الطبية في قسم الوضع الصحي فقط، وملف الهوية حقل أساسي في المعلومات الشخصية.",
  FILE_FIELD_NO_EXPLICIT_ANSWER: "حقل الملف لا يقبل «غير معروف» أو «لا ينطبق»: اجعله اختياريًا أو بشرط إن لم يكن مطلوبًا من الجميع.",
  FILE_FIELD_NOT_A_VALUE: "حقل الملف لا يُعبّأ هنا: تُرفع وثائقه من صفحة الوثائق.",
  SECTION_DOCUMENTS_PENDING: "لا يُتحقّق من القسم قبل مراجعة وثائقه: وثّق وثائقه المطلوبة وراجِع ما ينتظر التحقّق منها، من صفحة الوثائق.",
  // Documents of records (increment 5c)
  DOCUMENT_RECORD_NOT_FOUND: "هذا السجلّ غير موجود في ملف العضو.",
  DOCUMENT_RECORD_REMOVED: "أُزيل هذا السجلّ من الملف: لا تُرفع له وثيقة جديدة، وتبقى وثائقه السابقة للاطّلاع.",
  DOCUMENT_RECORD_CATEGORY: "لا تكون وثيقة السجلّ وثيقة هوية ولا وثيقة طبية، ولا تُرفع لحقل ملف وسجلّ معًا.",
  DRAFT_MISSING_CORE_FIELDS: "في الاستمارة حقول أساسية جديدة لا تحتويها هذه المسودّة: أضفها إليها من صفحة الاستمارة قبل نشرها.",

  // Activities and attendance (increment 7a)
  ACTIVITY_NOT_FOUND: "النشاط غير موجود.",
  ACTIVITY_TYPE_NOT_FOUND: "نوع النشاط غير موجود.",
  ATTENDANCE_NOT_FOUND: "بند الحضور غير موجود.",
  GUEST_NOT_FOUND: "الضيف غير موجود في هذا النشاط.",
  ACTIVITY_CANCELLED: "هذا النشاط ملغى: لا يُعدَّل ولا يُسجَّل فيه حضور.",
  ACTIVITY_HAS_ATTENDANCE: "لا يُلغى نشاط سُجّل فيه حضور أو ضيوف. إن سُجّل خطأً، احذف بنوده أولًا.",
  ACTIVITY_DAYS_RECORDED: "سُجّل حضور في أيام تقع خارج التواريخ الجديدة. صحّح التواريخ، أو احذف تلك البنود أولًا.",
  ACTIVITY_UNITS_TROOP_ONLY: "تُحدَّد الوحدات المعنية لأنشطة الفوج فقط.",
  ACTIVITY_UNIT_HAS_ATTENDANCE: "لهذه الوحدة حضور مسجّل في النشاط: لا تُزال منه.",
  ACTIVITY_PLACE_REQUIRED: "اختر الوحدة (أو المجموعة) التي يخصّها النشاط.",
  ATTENDANCE_DAY_OUTSIDE: "هذا اليوم ليس من أيام النشاط.",
  ATTENDANCE_FUTURE: "لا يُسجَّل الحضور قبل يوم النشاط.",
  ATTENDANCE_MEMBER_ENDED: "عضوية هذا الشخص منتهية: لا يُسجَّل له حضور جديد.",
  ATTENDANCE_ALREADY_RECORDED: "سُجّل حضور هذا العضو في هذا اليوم للتوّ من قِبل شخص آخر. حدّث الصفحة.",
  REMOVAL_REASON_REQUIRED: "اكتب سبب الحذف.",
  CANCEL_REASON_REQUIRED: "اكتب سبب الإلغاء.",

  // The badge catalogue (increment 8a)
  BADGE_GUIDE_NOT_FOUND: "دليل الشارات غير موجود.",
  BADGE_GUIDE_WITHDRAWN: "هذا الدليل لم يعد مستعملًا.",
  BADGE_NOT_FOUND: "الشارة غير موجودة.",
  BADGE_REQUIREMENT_NOT_FOUND: "المتطلب غير موجود.",
  BADGE_GROUP_MISMATCH: "هذه المجموعة ليست من دليل الشارة.",
  BADGE_NAME_TAKEN: "في الدليل شارة بهذا الاسم (لا تُميَّز المسافات ولا حالة الأحرف)، وقد تكون مخفيّة: أعِد إظهارها بدل إضافة غيرها.",
  BADGE_REQUIRES_ITSELF: "لا يشترط متطلبٌ الشارةَ التي هو منها.",
  BADGE_RULE_TOO_FEW: "العدد المطلوب من المتطلبات أكبر من عدد متطلبات الشارة غير المخفيّة: خفّض العدد أو اختر «كلّ المتطلبات» أوّلًا.",
  BADGE_RULE_COMPULSORY: "المتطلبات الإلزامية أكثر من العدد المطلوب للحصول على الشارة: ارفع العدد، أو ألغِ صفة الإلزام عن أحدها.",
  BADGE_RULE_IMPOSSIBLE: "لا يمكن الحصول على الشارة بهذه القاعدة: تحقّق من عدد المتطلبات المطلوب ومن المتطلبات الإلزامية.",
  BADGE_REQUIREMENT_IN_USE: "اجتاز عضوٌ هذا المتطلب: لا يتغيّر نصّه ولا بنوده ولا صفة الإلزام فيه ولا الشارة التي يطلبها. أخفِه وأضف متطلبًا جديدًا.",

  // Members' badges (increment 8b)
  MEMBER_BADGE_NOT_FOUND: "هذه الشارة غير موجودة في ملف العضو.",
  MEMBER_BADGE_REMOVED: "هذه الشارة محذوفة من ملف العضو، وتبقى للاطّلاع فقط.",
  BADGE_PASS_NOT_FOUND: "هذا المتطلب غير مسجَّل للعضو.",
  BADGE_ALREADY_CHOSEN: "اختار العضو هذه الشارة من قبل، وهي قيد العمل أو مكتسبة.",
  BADGE_NO_UNIT: "العضو ليس في وحدة: تُختار الشارة من دليل وحدته. أدخِله في وحدة أوّلًا، أو أدخِل شارة سابقة.",
  BADGE_NOT_UNIT_GUIDE: "هذه الشارة ليست من دليل وحدة العضو.",
  BADGE_WITHDRAWN: "هذه الشارة أو دليلها مخفيّ: لا تُختار.",
  BADGE_MEMBER_ENDED: "انتهت عضوية هذا العضو: لا تُسجَّل له شارات ولا أوسمة جديدة.",
  BADGE_FUTURE: "لا يُسجَّل تاريخ في المستقبل.",
  BADGE_FROZEN: "لا تتغيّر متطلبات شارة مكتسبة أو متوقّفة أو أُدخلت لاحقًا: ألغِ المنح أو استأنف الشارة أوّلًا.",
  BADGE_PASSED_BEFORE_CHOSEN: "تاريخ اجتياز المتطلب قبل تاريخ اختيار الشارة.",
  BADGE_PASSED_DATE: "بين المتطلبات المجتازة ما تاريخه قبل اختيار الشارة أو بعد الحصول عليها: صحّح التاريخ.",
  BADGE_DATES_ORDER: "التواريخ بغير ترتيبها: الاختيار، ثمّ الحصول، ثمّ التسليم؛ والتوقّف بعد الاختيار.",
  BADGE_REQUIREMENT_WITHDRAWN: "هذا المتطلب مخفيّ من الدليل: لا يُسجَّل اجتيازه.",
  BADGE_REQUIREMENT_ALREADY_PASSED: "سُجّل اجتياز هذا المتطلب للعضو من قبل.",
  BADGE_REQUIREMENT_OTHER_BADGE: "هذا المتطلب ليس من متطلبات هذه الشارة.",
  BADGE_NOT_MET: "لم تكتمل قاعدة الشارة بعد: لا تُمنح.",
  BADGE_NOT_EARNED: "لم تُمنح هذه الشارة بعد.",
  BADGE_ALREADY_EARNED: "هذه الشارة ممنوحة.",
  BADGE_PRESENTED_FIRST: "سُجّل تسليم هذه الشارة: احذف تاريخ التسليم أوّلًا، ثمّ ألغِ المنح.",
  BADGE_ALREADY_PRESENTED: "سُجّل تسليم هذه الشارة من قبل.",
  BADGE_STOPPED: "هذه الشارة متوقّفة: استأنفها أوّلًا.",
  BADGE_NOT_STOPPED: "هذه الشارة ليست متوقّفة.",
  BADGE_ENTERED_LATER: "شارة سابقة أُدخلت لاحقًا: لها تاريخ الحصول وحده، دون متطلبات.",
  MEDAL_NONE: "ليس لهذه المجموعة وسام.",
  MEDAL_NOT_EARNED: "لم يحصل العضو بعد على عدد شارات المجموعة اللازم للوسام.",
  MEDAL_BEFORE_EARNED: "تاريخ تسليم الوسام قبل حصول العضو عليه.",
  MEDAL_ALREADY_PRESENTED: "سُجّل تسليم هذا الوسام من قبل.",
  MEDAL_NOT_FOUND: "تسليم الوسام هذا غير موجود.",

  // The units' secretaries' health edits (increment 12a2, D117)
  HEALTH_STALE: "تغيّرت البيانات الصحية لهذا العضو، أو التعديل المقترح لها، بعد فتح الصفحة. حدّث الصفحة وراجعها ثم أعد المحاولة.",
  HEALTH_EDITS_OFF: "تعديل البيانات الصحية لأمين سرّ الفوج وحده الآن: لم يسمح لأمناء سرّ الوحدات باقتراح التعديلات.",
  HEALTH_CHANGE_NONE: "لم يتغيّر شيء عن البيانات الحالية. عدّل إجابة واحدة على الأقلّ.",
  HEALTH_CHANGE_NOT_FOUND: "هذا التعديل المقترح غير موجود.",
  HEALTH_CHANGE_CLOSED: "لم يعد هذا التعديل ينتظر: وُوفق عليه أو رُفض، أو سُحب، أو حلّ محلّه تعديل أحدث. حدّث الصفحة.",
  HEALTH_CHANGE_OWN: "أنت من اقترح هذا التعديل، فيوافق عليه أو يرفضه غيرك.",

  // The offices' registers and their files (12-offices.md §5)
  REGISTER_NOT_FOUND: "هذا السجلّ غير موجود.",
  REGISTER_FILE_NOT_FOUND: "هذا الملفّ غير موجود.",
  REGISTER_FILE_DUPLICATE: "هذا الملفّ نفسه مرفوع هنا من قبل.",
  REGISTER_FILES_FULL: "لكلّ كتاب أو محضر أو قيد 10 ملفّات على الأكثر.",

  // The secretariat's letters (increment 12b1, D118)
  LETTER_NOT_FOUND: "هذا الكتاب غير موجود.",
  LETTER_REGISTER_CLOSED: "لا تُسجَّل كتب جديدة في هذا السجلّ: المجموعة مؤرشفة، أو ليس لمجموعات هذه المرحلة أمناء.",
  LETTER_TO_CLOSED: "لا يصل الكتاب إلى هذه المجموعة: هي مؤرشفة، أو ليس لمجموعات هذه المرحلة أمناء. اختر جهة أخرى.",
  LETTER_FUTURE: "لا يكون تاريخ الكتاب في المستقبل.",
  LETTER_YEAR_FIXED: "رقم الكتاب يعود إلى سنته، فلا يُنقل إلى سنة أخرى. ألغِه وسجّله من جديد بتاريخه الصحيح.",
  LETTER_CANCELLED: "هذا الكتاب ملغى: لا يُعدَّل ولا يُضاف إليه شيء.",
  LETTER_RECEIVED: "سُجّل هذا الكتاب في وارد الجهة المرسَل إليها: لا يتغيّر موضوعه ولا تاريخه ولا ملفّاته. إن كان فيه خطأ فألغِه وسجّل كتابًا جديدًا.",
  LETTER_ALREADY_RECEIVED: "سُجّل هذا الكتاب في الوارد من قبل. حدّث الصفحة.",
  LETTER_SOURCE_CANCELLED: "ألغى المرسِل هذا الكتاب، فلا يُسجَّل في الوارد.",
  LETTER_FROM_INSIDE: "هذا الكتاب من داخل الفوج: لا يتغيّر موضوعه ولا المرسِل ولا المرسَل إليه.",
  LETTER_BEFORE_SENT: "تاريخ وصول الكتاب قبل تاريخ إرساله.",
  LETTER_REPLY: "اختر كتابًا غير ملغى من السجلّ نفسه: الصادر جواب على وارد، والوارد جواب على صادر.",
  LETTER_NUMBER_FIXED: "يُحدَّد الرقم لأوّل كتاب في السجلّ فقط، ثمّ يتسلسل الترقيم وحده.",

  // The councils' meetings and minutes (increment 12b2, D119)
  MEETING_NOT_FOUND: "هذه الجلسة غير موجودة.",
  MEETING_BODY_CLOSED: "لا تُسجَّل جلسات جديدة هنا: المجموعة مؤرشفة، أو ليس لمجموعات هذه المرحلة أمناء.",
  MEETING_PLAN_PAST: "موعد الجلسة قبل اليوم. إن كانت قد عُقدت فسجّل محضرها مباشرةً.",
  MEETING_FUTURE: "لا يُكتب محضر جلسة لم يأتِ يومها بعد.",
  MEETING_YEAR_FIXED: "رقم المحضر يعود إلى سنته، فلا يُنقل إلى سنة أخرى. ألغِه وسجّله من جديد بتاريخه الصحيح.",
  MEETING_NUMBER_FIXED: "يُحدَّد الرقم لأوّل محضر فقط، ثمّ يتسلسل الترقيم وحده.",
  MEETING_CANCELLED: "هذه الجلسة ملغاة: لا تُعدَّل ولا يُضاف إليها شيء.",
  MEETING_NOT_HELD: "لم تُسجَّل هذه الجلسة على أنّها عُقدت. سجّل ذلك أوّلًا، ثمّ اكتب محضرها.",
  MEETING_STILL_OPEN: "ما زال هذا المحضر قيد الكتابة. أقفله أوّلًا.",
  MEETING_CLOSED: "لم يكتمل إقفال هذا المحضر. أقفِله من صفحته.",
  MEETING_APPROVED: "أُقفل هذا المحضر، فلا يتغيّر فيه شيء. التصحيح يُكتب في محضر الجلسة التالية.",
  MEETING_EMPTY: "لا شيء في هذا المحضر بعد: ارفع ملفّه، أو اكتب فيه موضوعًا أو مقرّرًا واحدًا على الأقلّ.",
  MEETING_CHANGED: "تغيّر هذا المحضر بعد أن فتحت الصفحة. حدّثها وأعد المحاولة.",
  MEETING_NOT_IN_BODY: "في اللائحة اسم ليس من أعضاء هذا المجلس في يوم الجلسة. حدّث الصفحة وأعد المحاولة.",
  MEETING_LETTER: "اختر كتبًا غير ملغاة من وارد هذا المستوى نفسه.",
  MEETING_ITEM_NOT_FOUND: "هذا البند غير موجود. حدّث الصفحة.",
  MEETING_ITEMS_FULL: "في كلّ محضر 300 بند على الأكثر.",
  MEETING_ITEM_FOLLOWED: "سُجّل تنفيذ هذا البند أو أُنشئ نشاطه، فلا يُحذف.",
  MEETING_DONE_DATE: "تاريخ التنفيذ بين يوم الجلسة واليوم.",
  MEETING_ACTIVITY_CREATED: "أُنشئ هذا النشاط من قبل. حدّث الصفحة.",

  // The treasury's cash books (increment 12c1, D121)
  FUND_ENTRY_NOT_FOUND: "هذا القيد غير موجود.",
  FUND_CLOSED: "لا تُسجَّل قيود جديدة في هذا الصندوق: المجموعة مؤرشفة، أو ليس لمجموعات هذه المرحلة أمناء.",
  FUND_FUTURE: "لا يكون التاريخ في المستقبل.",
  FUND_AMOUNT: "اكتب المبلغ أرقامًا، أكبر من صفر: بالدولار حتى رقمين بعد الفاصلة، وبالليرة بلا كسور.",
  FUND_AMOUNT_FIXED: "لا يتغيّر مبلغ القيد ولا عملته ولا كونه داخلًا أو خارجًا. ألغِ القيد وسجّله من جديد.",
  FUND_ENTRY_CANCELLED: "هذا القيد ملغى: لا يُعدَّل ولا يُضاف إليه شيء.",
  FUND_AUDITED: "دقّق أمين صندوق الفوج هذا الصندوق حتى تاريخ لاحق لهذا القيد، فلا يتغيّر ما دُقّق ولا يُضاف إليه. التصحيح قيد جديد بتاريخ بعد التدقيق.",
  FUND_AUDIT_ORDER: "يكون تاريخ التدقيق بعد تاريخ التدقيق السابق لهذا الصندوق.",
  FUND_NUMBER_FIXED: "يُحدَّد المتسلسل لأوّل قيد في الصندوق فقط، ثمّ يتسلسل وحده.",
  FUND_OPENING_TAKEN: "في هذا الصندوق رصيد منقول بهذه العملة. إن كان خطأً فألغِه أوّلًا.",
  FUND_ACTIVITY: "اختر نشاطًا من فرع هذا الصندوق: نشاطًا للفوج، أو للوحدة نفسها أو لمجموعاتها.",
  FUND_ENTRY_LINKED: "هذا القيد من جمع اشتراكات أو من تسليم بين الصناديق، فيُصحَّح من هناك ليبقى مطابقًا لما سُجّل: ألغِ الدفعة الخاطئة من صفحة العضو في الاشتراك، أو ألغِ التسليم قبل استلامه.",

  // The dues and the handovers (increment 12c2, D122)
  DUES_PLAN_NOT_FOUND: "هذا الاشتراك غير موجود.",
  DUES_PERIOD: "هذه الفترة ليست من فترات هذا الاشتراك، أو أنّه أُوقف قبلها. حدّث الصفحة.",
  DUES_PERIOD_FAR: "لا تُسجَّل الدفعات لأكثر من سنة سلفًا.",
  DUES_EXEMPT: "هذا العضو معفى من هذه الفترة. حدّث الصفحة.",
  DUES_AMOUNT: "تغيّر مبلغ الاشتراك أو إعفاء العضو بعد أن فتحت الصفحة. حدّثها وأعد المحاولة.",
  DUES_COLLECTOR: "لا يجمع هذا الصندوق هذا الاشتراك.",
  DUES_NOT_CONCERNED: "لم يكن هذا العضو في هذه الفترة في مكان يشمله الاشتراك ويجمع فيه هذا الصندوق. حدّث الصفحة.",
  DUES_PAID: "دُفعت هذه الفترة لهذا العضو من قبل. حدّث الصفحة.",
  DUES_NOTHING: "اختر دفعة واحدة على الأقلّ.",
  DUES_TOO_MANY: "تُسجَّل 600 دفعة على الأكثر مرّة واحدة.",
  DUES_RATE_PAID: "سُجّلت دفعات لفترات تنتهي بعد هذا التاريخ. اختر تاريخًا بعد آخر فترة مدفوعة، أو ألغِ تلك الدفعات أوّلًا.",
  DUES_RATE_START: "يبدأ الاشتراك الشهري أو السنوي في أوّل الشهر.",
  DUES_RATE_YEAR: "بعد مبلغ سنوي، يبدأ المبلغ التالي حيث تنتهي إحدى سنواته: في أوّل الشهر الذي بدأ فيه، لئلّا تُقطع سنة.",
  DUES_RATE_TAKEN: "في هذا الاشتراك مبلغ يبدأ في هذا التاريخ.",
  DUES_RATE_LAST: "للاشتراك مبلغ واحد على الأقلّ. أضف المبلغ الجديد، ثمّ احذف هذا إن لزم.",
  DUES_RATE_NOT_FOUND: "هذا المبلغ غير موجود. حدّث الصفحة.",
  DUES_END: "يكون تاريخ الإيقاف بعد بداية الاشتراك، وبعد آخر فترة مدفوعة. ولا يبدأ مبلغ جديد بعد الإيقاف.",
  DUES_COLLECTOR_FIXED: "سُجّلت دفعات لهذا الاشتراك، فلا يتغيّر من يجمعه. أوقفه وأنشئ اشتراكًا جديدًا.",
  DUES_PLACE: "اختر وحدات أو مجموعات من فرع هذا الصندوق.",
  DUES_PLACES_REQUIRED: "اختر وحدة أو مجموعة واحدة على الأقلّ يشملها الاشتراك.",
  DUES_EXEMPTION_NOT_FOUND: "هذا الإعفاء غير موجود.",
  DUES_EXEMPTION_OVERLAP: "لهذا العضو إعفاء آخر في هذه المدّة. عدّله أو ألغِه أوّلًا.",
  DUES_EXEMPTION_CANCELLED: "هذا الإعفاء ملغى، فلا يتغيّر.",
  DUES_PAYMENT_NOT_FOUND: "هذه الدفعة غير موجودة.",
  DUES_PAYMENT_CANCELLED: "هذه الدفعة ملغاة.",
  DUES_COUNCIL_AMOUNT: "يُكتب مبلغ عضو المجلس من الأخ الثاني مع مبلغ عضو المجلس. اكتبه، أو اترك الاثنين فارغين.",
  SIBLING_SELF: "اختر عضوًا آخر: لا يكون العضو أخًا لنفسه.",
  SIBLING_ALREADY: "هذان العضوان أخوان في الملفّ من قبل.",
  SIBLING_NOT_LINKED: "هذا العضو ليس من إخوته في الملفّ. حدّث الصفحة.",
  SIBLING_CHANGED: "تغيّر إخوة أحد العضوين بعد أن فتحت الصفحة. حدّثها وأعد المحاولة.",
  FUND_TRANSFER_NOT_FOUND: "هذا التسليم غير موجود.",
  FUND_TRANSFER_TO: "يكون التسليم إلى صندوق من الفرع نفسه، فوقه أو تحته: من مجموعة إلى وحدتها أو إلى الفوج، ومن وحدة إلى الفوج أو إلى إحدى مجموعاتها، ومن الفوج إلى وحدة أو مجموعة.",
  FUND_TRANSFER_DONE: "استُلم هذا التسليم أو أُلغي، فلا يتغيّر.",
  FUND_TRANSFER_DATE: "يكون الاستلام يوم التسليم أو بعده، ولا يكون في المستقبل.",
  FUND_TRANSFER_PLAN: "اختر اشتراكًا من اشتراكات الصندوق المستلِم.",

  // Online join applications (increment 9a, D109)
  JOIN_APPLICATION_NOT_FOUND: "طلب الانتساب غير موجود.",
  JOIN_NOTE_NOT_FOUND: "هذه الملاحظة غير موجودة.",
  JOIN_FORM_CLOSED: "استقبال طلبات الانتساب عبر الموقع متوقّف حاليًا.",
  JOIN_CLOSED: "قُرِّر في هذا الطلب: لا تتغيّر بياناته ولا من استلمه. أعِد فتحه أوّلًا إن كان معتذَرًا عنه أو انسحب صاحبه.",
  JOIN_ERASED: "حُذفت بيانات هذا الطلب، وبقي سطرًا للإحصاء فقط: لا يتغيّر.",
  JOIN_STEP_NOT_ALLOWED: "لا ينتقل الطلب إلى هذه المرحلة من مرحلته الحالية.",
  JOIN_REASON_REQUIRED: "اكتب السبب.",
  JOIN_ERASE_NOT_DECIDED: "تُحذف بيانات الطلب بعد الاعتذار عنه أو انسحاب صاحبه أو استبعاده فقط.",
  JOIN_BIRTH_DATE: "تاريخ الميلاد غير صحيح: لا يكون في المستقبل ولا قبل سنة 1900.",
  JOIN_NOTE_FUTURE: "لا تُسجَّل ملاحظة بتاريخ في المستقبل.",
  JOIN_NOTE_BEFORE: "تاريخ الملاحظة قبل وصول الطلب.",
  JOIN_ACCEPT_VIA: "يُقبل الطلب من «قبول الطلب»: يُنشأ فيه ملفّ العضو ويوضع في وحدته.",
  JOIN_ACCEPT_FROM: "يُقبل الطلب وهو قيد المتابعة أو في قائمة الانتظار. استلمه أوّلًا إن كان جديدًا.",
  JOIN_ACCEPT_MEMBER: "لم يُقبل الطلب: يُقبل مع ملفّ العضو الذي أُنشئ له ووضعه في وحدته.",
  JOIN_FEE_NOT_ACCEPTED: "يُتابَع الاشتراك بعد قبول الطلب.",
  JOIN_FEE_DATE: "تاريخ دفع الاشتراك غير صحيح: لا يكون في المستقبل.",
  STAGE_AGES_OVERLAP: "تتداخل هذه الأعمار مع أعمار مرحلة أخرى: لكلّ عمر مرحلة واحدة.",
  STAGE_AGES_ORDER: "الأعمار غير صحيحة: سنّ البداية أصغر من سنّ النهاية، وكلتاهما بين 3 و100.",
  JOIN_STATUS_STALE: "تغيّرت مرحلة الطلب للتوّ من قِبل شخص آخر. حدّث الصفحة ثم أعد المحاولة.",
  JOIN_UNCHANGED: "الطلب في هذه المرحلة أصلًا.",
  JOIN_PHONE_REQUIRED: "اكتبوا رقم هاتف الأب أو الأمّ، واحدًا على الأقلّ.",
  JOIN_PHONE_INVALID: "رقم الهاتف غير صحيح: اكتبوه كما يُتّصل به، مثل 03 123 456 أو 70 123 456، أو بالرمز الدولي.",
  JOIN_REFERENCE_FAILED: "تعذّر توليد رقم فريد للطلب. أعيدوا المحاولة.",
  // Reports and exports (increment 10a).
  REPORT_NOT_FOUND: "هذا التقرير غير موجود.",
} as const;

export type RegistryErrorCode = keyof typeof MESSAGES;

export class RegistryError extends Error {
  readonly code: RegistryErrorCode;
  /** For INVALID_INPUT: the input fields that failed validation. */
  readonly fields: string[];
  constructor(code: RegistryErrorCode, options: { message?: string; fields?: string[] } = {}) {
    super(options.message ?? MESSAGES[code]);
    this.name = "RegistryError";
    this.code = code;
    this.fields = options.fields ?? [];
  }
}

export function fail(code: RegistryErrorCode, options?: { message?: string; fields?: string[] }): never {
  throw new RegistryError(code, options);
}

/** Database rule codes (RAISE EXCEPTION 'RF_...') → registry error codes. */
const DB_CODES: Record<string, RegistryErrorCode> = {
  RF_MEMBER_MUST_START_ACTIVE: "MEMBER_MUST_START_ACTIVE",
  RF_MEMBER_CODE_IMMUTABLE: "MEMBER_CODE_IMMUTABLE",
  RF_STATUS_NEEDS_HISTORY: "STATUS_NEEDS_HISTORY",
  RF_STATUS_STALE: "STATUS_STALE",
  RF_STATUS_UNCHANGED: "STATUS_UNCHANGED",
  RF_MEMBER_HAS_CURRENT_PLACEMENT: "MEMBER_HAS_CURRENT_PLACEMENT",
  RF_UM_MEMBERSHIP_ENDED: "MEMBERSHIP_ENDED",
  RF_OA_MEMBERSHIP_ENDED: "MEMBERSHIP_ENDED",
  RF_GM_STARTS_BEFORE_UNIT_MEMBERSHIP: "STARTS_BEFORE_PARENT",
  RF_GM_UNIT_MEMBERSHIP_NOT_CURRENT: "PARENT_NOT_CURRENT",
  RF_GM_ENDS_AFTER_UNIT_MEMBERSHIP: "ENDS_AFTER_PARENT",
  RF_GM_GROUP_ARCHIVED: "GROUP_ARCHIVED",
  RF_UM_ALREADY_CURRENT: "ALREADY_IN_UNIT",
  RF_GM_ALREADY_CURRENT: "ALREADY_IN_GROUP",
  RF_UM_OVERLAP: "PERIOD_OVERLAP",
  RF_GM_OVERLAP: "PERIOD_OVERLAP",
  RF_OA_ANCHOR_OF_ANOTHER_MEMBER: "ANCHOR_OF_ANOTHER_MEMBER",
  RF_OA_STARTS_BEFORE_MEMBERSHIP: "STARTS_BEFORE_PARENT",
  RF_OA_ANCHOR_NOT_CURRENT: "PARENT_NOT_CURRENT",
  RF_OA_ENDS_AFTER_MEMBERSHIP: "ENDS_AFTER_PARENT",
  RF_OA_POSITION_OF_ANOTHER_UNIT: "POSITION_OF_ANOTHER_UNIT",
  RF_OA_POSITION_ARCHIVED: "POSITION_ARCHIVED",
  RF_OA_MAX_HOLDERS: "MAX_HOLDERS",
  RF_UM_HAS_CURRENT_DEPENDANTS: "HAS_CURRENT_DEPENDANTS",
  RF_GM_HAS_CURRENT_ASSIGNMENTS: "HAS_CURRENT_DEPENDANTS",
  RF_HISTORY_DELETE_FORBIDDEN: "HISTORY_IMMUTABLE",
  RF_HISTORY_REOPEN_FORBIDDEN: "HISTORY_IMMUTABLE",
  RF_HISTORY_IDENTITY_IMMUTABLE: "HISTORY_IMMUTABLE",
  RF_APPEND_ONLY: "APPEND_ONLY",
  RF_GROUP_UNIT_IMMUTABLE: "GROUP_UNIT_IMMUTABLE",
  RF_GROUP_HAS_CURRENT_MEMBERS: "GROUP_HAS_CURRENT_MEMBERS",
  RF_POSITION_SYSTEM_PROTECTED: "POSITION_SYSTEM_PROTECTED",
  RF_POSITION_SCOPE_IMMUTABLE: "POSITION_SCOPE_IMMUTABLE",
  RF_USER_DELETE_FORBIDDEN: "USER_DELETE_FORBIDDEN",
  RF_SESSION_VERSION_DECREASE: "INVALID_INPUT",
  RF_ROLE_SYSTEM_PROTECTED: "ROLE_SYSTEM_PROTECTED",
  RF_RA_INSERTED_REVOKED: "INVALID_INPUT",
  RF_RA_SCOPE_NOT_ALLOWED: "ROLE_SCOPE_NOT_ALLOWED",
  RF_RA_GROUP_ARCHIVED: "GROUP_ARCHIVED",
  RF_RA_APPOINTMENT_ENDED: "OFFICE_ACCESS_NONE",
  RF_RA_APPOINTMENT_MISMATCH: "INVALID_INPUT",
  RF_POSITION_ROLE: "INVALID_INPUT",
  RF_LAST_SYSTEM_ADMIN: "LAST_SYSTEM_ADMIN",
  RF_LINK_INSERTED_CLOSED: "INVALID_INPUT",
  RF_LINK_EXPIRED: "LINK_INVALID",
  RF_PROFILE_INSERTED_REMOVED: "INVALID_INPUT",
  RF_REFERENCE_KEY_IMMUTABLE: "REFERENCE_KEY_IMMUTABLE",
  RF_FOUR_EYES: "FOUR_EYES",
  RF_REVIEW_STALE: "REVIEW_STALE",
  RF_REVIEW_NOT_SUBMITTED: "NOT_SUBMITTED",
  RF_MEMBER_NOT_VERIFIED: "MEMBER_NOT_VERIFIED",
  RF_MEMBER_MUST_START_DRAFT: "INVALID_INPUT",
  RF_CONFIG_STARTS_DRAFT: "INVALID_INPUT",
  RF_CONFIG_PUBLISHED_FROZEN: "CONFIG_FROZEN",
  RF_FIELD_IDENTITY_IMMUTABLE: "REFERENCE_KEY_IMMUTABLE",
  RF_FIELD_TYPE_NOT_ALLOWED: "INVALID_INPUT",
  RF_HEALTH_PINNED: "HEALTH_PINNED",
  RF_SENSITIVITY_BELOW_FLOOR: "SENSITIVITY_BELOW_FLOOR",
  RF_FIELD_LOCKED_REQUIRED: "FIELD_LOCKED_REQUIRED",
  RF_CORE_FIELD_FIXED: "CORE_FIELD_FIXED",
  RF_FIELD_LIMIT_NOT_ALLOWED: "INVALID_INPUT",
  RF_CUSTOM_VALUE_TYPE: "FIELD_VALUE_INVALID",
  RF_DOCUMENT_KEPT: "HISTORY_IMMUTABLE",
  RF_DOCUMENT_STARTS_PENDING: "INVALID_INPUT",
  RF_DOCUMENT_FIXED: "INVALID_INPUT",
  RF_DOCUMENT_REPLACE: "DOCUMENT_REPLACE_INVALID",
  RF_DOCUMENT_REVIEWED: "DOCUMENT_REVIEWED",
  RF_DOCUMENT_PURGED: "DOCUMENT_PURGED",
  RF_DOCUMENT_RETAINED: "DOCUMENT_RETAINED",
  RF_UPLOAD_USED: "UPLOAD_USED",
  RF_UPLOAD_FIXED: "INVALID_INPUT",
  RF_UPLOAD_EXPIRED: "UPLOAD_EXPIRED",
  RF_UPLOAD_MISMATCH: "INVALID_INPUT",
  RF_DOCUMENT_FIELD: "DOCUMENT_FIELD_MISMATCH",
  RF_FIELD_DOCUMENT_CATEGORY: "FILE_FIELD_CATEGORY_NOT_ALLOWED",
  RF_FILE_FIELD_NO_EXPLICIT_ANSWER: "FILE_FIELD_NO_EXPLICIT_ANSWER",
  RF_SECTION_DOCUMENTS_NOT_VERIFIED: "SECTION_DOCUMENTS_PENDING",
  // The application checks the record first; the database refuses a record removed meanwhile.
  RF_DOCUMENT_RECORD: "DOCUMENT_RECORD_REMOVED",
  RF_RANK_STAGE: "RANK_STAGE_MISMATCH",
  RF_ACTIVITY_CANCELLED: "ACTIVITY_CANCELLED",
  RF_ACTIVITY_HAS_ATTENDANCE: "ACTIVITY_HAS_ATTENDANCE",
  RF_ACTIVITY_DAYS_RECORDED: "ACTIVITY_DAYS_RECORDED",
  RF_ACTIVITY_UNITS_TROOP_ONLY: "ACTIVITY_UNITS_TROOP_ONLY",
  RF_ACTIVITY_UNIT_HAS_ATTENDANCE: "ACTIVITY_UNIT_HAS_ATTENDANCE",
  RF_ATTENDANCE_DAY: "ATTENDANCE_DAY_OUTSIDE",
  RF_ATTENDANCE_FUTURE: "ATTENDANCE_FUTURE",
  RF_ATTENDANCE_MEMBER_ENDED: "ATTENDANCE_MEMBER_ENDED",
  RF_BADGE_RULE: "BADGE_RULE_IMPOSSIBLE",
  RF_BADGE_REQUIREMENT_IN_USE: "BADGE_REQUIREMENT_IN_USE",
  RF_BADGE_FUTURE: "BADGE_FUTURE",
  RF_BADGE_MEMBER_ENDED: "BADGE_MEMBER_ENDED",
  RF_BADGE_CHOOSE_FIRST: "INVALID_INPUT",
  RF_BADGE_NO_UNIT: "BADGE_NO_UNIT",
  RF_BADGE_WITHDRAWN: "BADGE_WITHDRAWN",
  RF_BADGE_NOT_UNIT_GUIDE: "BADGE_NOT_UNIT_GUIDE",
  RF_BADGE_FROZEN: "BADGE_FROZEN",
  RF_BADGE_PASSED_BEFORE_CHOSEN: "BADGE_PASSED_BEFORE_CHOSEN",
  RF_BADGE_REQUIREMENT_WITHDRAWN: "BADGE_REQUIREMENT_WITHDRAWN",
  RF_BADGE_PASSED_DATE: "BADGE_PASSED_DATE",
  RF_BADGE_NOT_MET: "BADGE_NOT_MET",
  RF_MEDAL_NONE: "MEDAL_NONE",
  RF_MEDAL_NOT_EARNED: "MEDAL_NOT_EARNED",
  RF_MEDAL_BEFORE_EARNED: "MEDAL_BEFORE_EARNED",
  // The units' secretaries' health edits (increment 12a2)
  RF_HEALTH_EDITS_OFF: "HEALTH_EDITS_OFF",
  RF_HEALTH_CHANGE_CLOSED: "HEALTH_CHANGE_CLOSED",
  RF_HEALTH_CHANGE_STARTS_WAITING: "INVALID_INPUT",
  RF_HEALTH_CHANGE_VALUES: "INVALID_INPUT",
  // The secretariat's letters (increment 12b1)
  RF_LETTER_INSERTED_CANCELLED: "INVALID_INPUT",
  RF_LETTER_GROUP_ARCHIVED: "LETTER_REGISTER_CLOSED",
  RF_LETTER_CANCELLED: "LETTER_CANCELLED",
  RF_LETTER_YEAR_FIXED: "LETTER_YEAR_FIXED",
  RF_LETTER_FROM_INSIDE: "LETTER_FROM_INSIDE",
  RF_LETTER_RECEIVED: "LETTER_RECEIVED",
  RF_LETTER_FUTURE: "LETTER_FUTURE",
  RF_LETTER_NOT_SENT_HERE: "LETTER_NOT_FOUND",
  RF_LETTER_SOURCE_CANCELLED: "LETTER_SOURCE_CANCELLED",
  RF_LETTER_ALREADY_RECEIVED: "LETTER_ALREADY_RECEIVED",
  RF_LETTER_BEFORE_SENT: "LETTER_BEFORE_SENT",
  RF_LETTER_REPLY: "LETTER_REPLY",
  RF_LETTER_NUMBER_FIXED: "LETTER_NUMBER_FIXED",
  // The councils' meetings and minutes (increment 12b2)
  RF_MEETING_STARTS_OPEN: "INVALID_INPUT",
  RF_MEETING_GROUP_ARCHIVED: "MEETING_BODY_CLOSED",
  RF_MEETING_CANCELLED: "MEETING_CANCELLED",
  RF_MEETING_APPROVED: "MEETING_APPROVED",
  RF_MEETING_CLOSED: "MEETING_CLOSED",
  RF_MEETING_STILL_OPEN: "MEETING_STILL_OPEN",
  RF_MEETING_NOT_HELD: "MEETING_NOT_HELD",
  RF_MEETING_STEP: "MEETING_CHANGED",
  RF_MEETING_YEAR_FIXED: "MEETING_YEAR_FIXED",
  RF_MEETING_NUMBER_FIXED: "MEETING_NUMBER_FIXED",
  RF_MEETING_FUTURE: "MEETING_FUTURE",
  RF_MEETING_EMPTY: "MEETING_EMPTY",
  RF_MEETING_LETTER: "MEETING_LETTER",
  RF_MEETING_ITEM_FOLLOWED: "MEETING_ITEM_FOLLOWED",
  RF_MEETING_DONE_DATE: "MEETING_DONE_DATE",
  RF_MEETING_ACTIVITY_CREATED: "MEETING_ACTIVITY_CREATED",
  RF_MEETING_ACTIVITY_ELSEWHERE: "INVALID_INPUT",
  // The treasury's cash books (increment 12c1)
  RF_FUND_ENTRY_INSERTED_CANCELLED: "INVALID_INPUT",
  RF_FUND_GROUP_ARCHIVED: "FUND_CLOSED",
  RF_FUND_ENTRY_CANCELLED: "FUND_ENTRY_CANCELLED",
  RF_FUND_AMOUNT_FIXED: "FUND_AMOUNT_FIXED",
  RF_FUND_FUTURE: "FUND_FUTURE",
  RF_FUND_AUDITED: "FUND_AUDITED",
  RF_FUND_ACTIVITY: "FUND_ACTIVITY",
  RF_FUND_NUMBER_FIXED: "FUND_NUMBER_FIXED",
  RF_FUND_AUDIT_FIXED: "INVALID_INPUT",
  RF_FUND_AUDIT_ORDER: "FUND_AUDIT_ORDER",
  // The dues and the handovers (increment 12c2)
  RF_DUES_COLLECTOR_FIXED: "DUES_COLLECTOR_FIXED",
  RF_DUES_END: "DUES_END",
  RF_DUES_RATE_FIXED: "INVALID_INPUT",
  RF_DUES_RATE_PAID: "DUES_RATE_PAID",
  RF_DUES_RATE_YEAR: "DUES_RATE_YEAR",
  RF_DUES_NO_RATE: "DUES_RATE_LAST",
  RF_DUES_PLACE_FIXED: "INVALID_INPUT",
  RF_DUES_PLACE: "DUES_PLACE",
  RF_DUES_INSERTED_CANCELLED: "INVALID_INPUT",
  RF_DUES_EXEMPTION_CANCELLED: "DUES_EXEMPTION_CANCELLED",
  RF_DUES_EXEMPTION_OVERLAP: "DUES_EXEMPTION_OVERLAP",
  RF_DUES_PAYMENT_CANCELLED: "DUES_PAYMENT_CANCELLED",
  RF_DUES_PAYMENT_FIXED: "INVALID_INPUT",
  RF_DUES_PERIOD: "DUES_PERIOD",
  RF_DUES_PERIOD_FAR: "DUES_PERIOD_FAR",
  RF_DUES_EXEMPT: "DUES_EXEMPT",
  RF_DUES_AMOUNT: "DUES_AMOUNT",
  RF_DUES_COLLECTOR: "DUES_COLLECTOR",
  RF_DUES_NOT_CONCERNED: "DUES_NOT_CONCERNED",
  RF_DUES_ENTRY: "INVALID_INPUT",
  RF_DUES_ENTRY_TOTAL: "FUND_ENTRY_LINKED",
  RF_FUND_TRANSFER_INSERTED: "INVALID_INPUT",
  RF_FUND_TRANSFER_ENTRY: "FUND_ENTRY_LINKED",
  RF_FUND_TRANSFER_PLAN: "FUND_TRANSFER_PLAN",
  RF_FUND_TRANSFER_FIXED: "FUND_TRANSFER_DONE",
  RF_SIBLING_REMOVED: "SIBLING_CHANGED",
  RF_SIBLING_INSERTED_REMOVED: "INVALID_INPUT",
  // The registers' files
  RF_REGISTER_FILES_FULL: "REGISTER_FILES_FULL",
  RF_REGISTER_FILE_FIXED: "REGISTER_FILE_NOT_FOUND",
  // Online join applications (increment 9a)
  RF_JOIN_INSERTED_DECIDED: "INVALID_INPUT",
  RF_JOIN_LATE_CHILD: "INVALID_INPUT",
  RF_JOIN_ERASED: "JOIN_ERASED",
  RF_JOIN_ERASE_ORDER: "INVALID_INPUT",
  RF_JOIN_ERASE_NOT_DECIDED: "JOIN_ERASE_NOT_DECIDED",
  RF_JOIN_CLOSED: "JOIN_CLOSED",
  RF_JOIN_BIRTH_DATE: "JOIN_BIRTH_DATE",
  RF_JOIN_STEP_NOT_ALLOWED: "JOIN_STEP_NOT_ALLOWED",
  RF_JOIN_REASON_REQUIRED: "JOIN_REASON_REQUIRED",
  RF_JOIN_STEP_AUTHOR: "INVALID_INPUT",
  RF_JOIN_STEP_FORGED: "INVALID_INPUT",
  RF_JOIN_NOTE_FUTURE: "JOIN_NOTE_FUTURE",
  RF_JOIN_NOTE_BEFORE: "JOIN_NOTE_BEFORE",
  RF_JOIN_ACCEPT_MEMBER: "JOIN_ACCEPT_MEMBER",
  RF_JOIN_FEE_AUTHOR: "INVALID_INPUT",
  RF_JOIN_FEE_DATE: "JOIN_FEE_DATE",
  RF_STAGE_AGES_OVERLAP: "STAGE_AGES_OVERLAP",
};

/**
 * Partial unique indexes (unknown to Prisma) → registry error codes. Prisma
 * reports them as P2002 with the table and the indexed columns, not the index
 * name, so each is recognised by its table and one distinctive column.
 */
const UNIQUE_INDEXES: { model: string; column: string; code: RegistryErrorCode }[] = [
  { model: "UnitMembership", column: "memberId", code: "ALREADY_IN_UNIT" }, // UnitMembership_one_current_per_member
  { model: "GroupMembership", column: "groupId", code: "ALREADY_IN_GROUP" }, // GroupMembership_one_current_per_member_group
  { model: "OfficialAssignment", column: "positionId", code: "DUPLICATE_ASSIGNMENT" }, // OfficialAssignment_no_duplicate_current
  { model: "ScoutGroup", column: "name", code: "GROUP_NAME_TAKEN" }, // ScoutGroup_unique_active_name
  { model: "Position", column: "titleAr", code: "POSITION_TITLE_TAKEN" }, // Position_unique_active_title
  { model: "User", column: "username", code: "USERNAME_TAKEN" },
  { model: "User", column: "memberId", code: "MEMBER_HAS_ACCOUNT" },
  { model: "Role", column: "key", code: "ROLE_KEY_TAKEN" },
  { model: "RoleAssignment", column: "roleId", code: "ROLE_ALREADY_GRANTED" }, // RoleAssignment_no_duplicate_active
  { model: "RoleAssignment", column: "officialAssignmentId", code: "OFFICE_ACCESS_NONE" }, // RoleAssignment_one_live_per_appointment
  { model: "OfficeOption", column: "permission", code: "OFFICE_OPTIONS_CHANGED" }, // OfficeOption_one_per_place
  { model: "HealthChangeRequest", column: "memberId", code: "HEALTH_STALE" }, // HealthChangeRequest_one_waiting_per_member
  { model: "Letter", column: "sourceId", code: "LETTER_ALREADY_RECEIVED" }, // Letter_received_once
  { model: "RegisterFile", column: "sha256", code: "REGISTER_FILE_DUPLICATE" }, // RegisterFile_once, _once_in_meeting, _once_in_fund_entry
  { model: "FundEntry", column: "currency", code: "FUND_OPENING_TAKEN" }, // FundEntry_opening_once
  { model: "DuesPayment", column: "periodStart", code: "DUES_PAID" }, // DuesPayment_once
  { model: "DuesRate", column: "startDate", code: "DUES_RATE_TAKEN" }, // DuesRate_planId_startDate_key
  { model: "DuesPlanPlace", column: "unitId", code: "DUES_PLACE" }, // DuesPlanPlace_once
  { model: "SiblingLink", column: "memberId", code: "SIBLING_CHANGED" }, // SiblingLink_standing
  { model: "MeetingAttendance", column: "memberId", code: "MEETING_CHANGED" }, // MeetingAttendance_meetingId_memberId_key
  { model: "MeetingLetter", column: "letterId", code: "MEETING_CHANGED" }, // MeetingLetter_pkey
  { model: "AccountLink", column: "userId", code: "LINK_CONFLICT" }, // AccountLink_one_live_per_user
  { model: "MemberAddress", column: "memberId", code: "ADDRESS_ALREADY_CURRENT" }, // MemberAddress_one_current
  { model: "CourseParticipation", column: "courseId", code: "ALREADY_IN_COURSE" }, // CourseParticipation_one_per_member
  { model: "StudyParticipation", column: "studyId", code: "ALREADY_IN_STUDY" }, // StudyParticipation_one_per_member
  { model: "WoodBadgeQualification", column: "levelId", code: "WOOD_BADGE_ALREADY_HELD" }, // WoodBadgeQualification_one_per_level
  { model: "MemberLanguage", column: "memberId", code: "ALREADY_LISTED" }, // MemberLanguage_one_listed / _one_named
  { model: "MemberHobby", column: "memberId", code: "ALREADY_LISTED" }, // MemberHobby_one_listed / _one_named
  { model: "FieldDefinition", column: "key", code: "FIELD_KEY_TAKEN" },
  { model: "FieldOption", column: "key", code: "OPTION_KEY_TAKEN" },
  { model: "ProfileSchemaVersion", column: "status", code: "DRAFT_EXISTS" }, // ProfileSchemaVersion_one_draft
  // Expression indexes on the name's key: Prisma names no column, so the model alone tells them apart.
  { model: "ScoutingCourseType", column: "", code: "LIST_NAME_TAKEN" }, // ScoutingCourseType_name_unique
  { model: "LeadershipStudyType", column: "", code: "LIST_NAME_TAKEN" }, // LeadershipStudyType_name_unique
  { model: "AttendanceRecord", column: "memberId", code: "ATTENDANCE_ALREADY_RECORDED" }, // AttendanceRecord_one_per_day
  { model: "ScoutingActivityType", column: "", code: "LIST_NAME_TAKEN" }, // ScoutingActivityType_label_unique
  { model: "Badge", column: "", code: "BADGE_NAME_TAKEN" }, // Badge_name_unique (its key is generated)
  { model: "MemberBadge", column: "badgeId", code: "BADGE_ALREADY_CHOSEN" }, // MemberBadge_open_unique
  { model: "MemberBadgeRequirement", column: "requirementId", code: "BADGE_REQUIREMENT_ALREADY_PASSED" }, // MemberBadgeRequirement_open_unique
  { model: "MemberMedal", column: "groupId", code: "MEDAL_ALREADY_PRESENTED" }, // MemberMedal_open_unique
];

/** CHECK constraints whose violation the reader can fix (the others mean a bug and stay errors). */
const CHECK_CONSTRAINTS: Record<string, RegistryErrorCode> = {
  MemberAddress_period: "END_BEFORE_START",
  MemberEducation_period: "END_BEFORE_START",
  MemberEmployment_period: "END_BEFORE_START",
  ScoutingCourse_period: "END_BEFORE_START",
  LeadershipStudy_period: "END_BEFORE_START",
  LeadershipMembership_period: "END_BEFORE_START",
  ExternalPosition_period: "END_BEFORE_START",
  ScoutingTask_period: "END_BEFORE_START",
  SectionReview_note: "NOTE_REQUIRED",
  MemberDocument_class: "DOCUMENT_CLASS_BELOW_FLOOR",
  DocumentUpload_class: "DOCUMENT_CLASS_BELOW_FLOOR",
  MemberDocument_period: "END_BEFORE_START",
  DocumentUpload_period: "END_BEFORE_START",
  MemberDocument_four_eyes: "DOCUMENT_FOUR_EYES",
  MemberDocument_rejection_reason: "REJECTION_REASON_REQUIRED",
  MemberDocument_withdrawal: "DOCUMENT_VERIFIED_KEPT",
  FieldDefinition_document_category: "FILE_FIELD_CATEGORY_REQUIRED",
  MemberDocument_record: "DOCUMENT_RECORD_CATEGORY",
  DocumentUpload_record: "DOCUMENT_RECORD_CATEGORY",
  ScoutingCourse_year: "SESSION_YEAR_MISMATCH",
  LeadershipStudy_year: "SESSION_YEAR_MISMATCH",
  ScoutingCourseType_required: "INVALID_INPUT",
  LeadershipStudyType_required: "INVALID_INPUT",
  ScoutingActivity_period: "END_BEFORE_START",
  ScoutingActivity_times: "INVALID_INPUT",
  ScoutingActivity_required: "INVALID_INPUT",
  ScoutingActivity_level: "ACTIVITY_PLACE_REQUIRED",
  AttendanceRecord_required: "REMOVAL_REASON_REQUIRED",
  ActivityGuest_required: "INVALID_INPUT",
  ScoutingActivityType_key_format: "INVALID_INPUT",
  Badge_required: "INVALID_INPUT",
  Badge_pass_count: "INVALID_INPUT",
  BadgeRequirement_required: "INVALID_INPUT",
  BadgeRequirement_not_itself: "BADGE_REQUIRES_ITSELF",
  MemberBadge_dates: "BADGE_DATES_ORDER",
  MemberBadge_text: "INVALID_INPUT",
  MemberBadge_steps: "INVALID_INPUT",
  MemberBadge_earned_or_stopped: "BADGE_STOPPED",
  MemberBadgeRequirement_simplified: "INVALID_INPUT",
  MemberBadgeRequirement_text: "INVALID_INPUT",
  MemberMedal_text: "INVALID_INPUT",
  HealthChangeRequest_fields: "INVALID_INPUT",
  HealthChangeRequest_waiting: "INVALID_INPUT",
  HealthChangeRequest_four_eyes: "HEALTH_CHANGE_OWN",
  HealthChangeRequest_note: "INVALID_INPUT",
  Letter_required: "INVALID_INPUT",
  Letter_lengths: "INVALID_INPUT",
  Letter_to_itself: "INVALID_INPUT",
  Letter_direction: "INVALID_INPUT",
  Letter_cancelled: "INVALID_INPUT",
  RegisterFile_withdrawn: "INVALID_INPUT",
  FundEntry_amount: "FUND_AMOUNT",
  FundEntry_opening: "INVALID_INPUT",
  FundEntry_required: "INVALID_INPUT",
  FundEntry_lengths: "INVALID_INPUT",
  FundEntry_cancelled: "INVALID_INPUT",
  FundAudit_lengths: "INVALID_INPUT",
  DuesPlan_collector: "INVALID_INPUT",
  DuesPlan_required: "INVALID_INPUT",
  DuesPlan_lengths: "INVALID_INPUT",
  DuesRate_amount: "FUND_AMOUNT",
  DuesRate_start: "DUES_RATE_START",
  DuesRate_options: "INVALID_INPUT",
  DuesPayment_rank: "INVALID_INPUT",
  SiblingLink_removed: "INVALID_INPUT",
  DuesExemption_percent: "INVALID_INPUT",
  DuesExemption_dates: "INVALID_INPUT",
  DuesExemption_lengths: "INVALID_INPUT",
  DuesExemption_cancelled: "INVALID_INPUT",
  DuesPayment_amount: "FUND_AMOUNT",
  DuesPayment_lengths: "INVALID_INPUT",
  DuesPayment_cancelled: "INVALID_INPUT",
  FundTransfer_branch: "FUND_TRANSFER_TO",
  FundTransfer_amount: "FUND_AMOUNT",
  FundTransfer_lengths: "INVALID_INPUT",
  FundTransfer_received: "INVALID_INPUT",
  FundTransfer_cancelled: "INVALID_INPUT",
  JoinSettings_values: "INVALID_INPUT",
  JoinSubmission_required: "INVALID_INPUT",
  JoinSubmission_lengths: "INVALID_INPUT",
  JoinApplication_required: "INVALID_INPUT",
  JoinApplication_lengths: "INVALID_INPUT",
  JoinApplication_years: "INVALID_INPUT",
  JoinApplication_reason: "JOIN_REASON_REQUIRED",
  JoinApplication_accepted: "JOIN_ACCEPT_MEMBER",
  JoinApplication_fee: "JOIN_FEE_NOT_ACCEPTED",
  StageDefinition_ages: "STAGE_AGES_ORDER",
  JoinApplicationNote_text: "INVALID_INPUT",
  JoinApplicationNote_removal: "REMOVAL_REASON_REQUIRED",
};

/** Turns a database error into a RegistryError when it is one of our rules; otherwise returns it unchanged. */
export function toRegistryError(err: unknown): unknown {
  if (err instanceof RegistryError) return err;
  const text =
    err instanceof Prisma.PrismaClientKnownRequestError
      ? `${err.message} ${JSON.stringify(err.meta ?? {})}`
      : err instanceof Error
        ? err.message
        : "";
  const rule = /\b(RF_[A-Z_]+)/.exec(text)?.[1];
  if (rule && DB_CODES[rule]) return new RegistryError(DB_CODES[rule]);
  const check = /check constraint \\?"(\w+)\\?"/.exec(text)?.[1];
  if (check && CHECK_CONSTRAINTS[check]) return new RegistryError(CHECK_CONSTRAINTS[check]);
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    const model = String(err.meta?.modelName ?? "");
    const target = JSON.stringify(err.meta?.target ?? "");
    const match = UNIQUE_INDEXES.find((u) => u.model === model && target.includes(u.column));
    if (match) return new RegistryError(match.code);
  }
  return err;
}
