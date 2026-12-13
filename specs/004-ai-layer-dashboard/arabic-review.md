# Arabic review sheet (T123, owner decision 16)

Every Arabic string that spec 004 added to the product, in one place, with its English meaning. Nothing here has been
checked by a native reviewer: the words are the coding agent's drafts. **How to mark it:** write `ok` in the last column, or
the corrected Arabic. Send the sheet back (or just the rows that change) and the corrections are applied in one commit;
`packages/checks/tests` pins the English and the structure, not the Arabic wording, so a changed word breaks nothing.

Where a string appears in more than one file it is listed once, with every place. Text with `${...}` or `<...>` holds a
value that the program fills in. Rules for the wording: formal and plain (no slang), the same word for the same thing
everywhere (a "run" is *تشغيل*, a "check" is *فحص*, a "finding" is *ملاحظة*, a "screen" is *شاشة*), and nothing that sounds like the
AI decided a result.


## A. The report: the AI section, the persona sentence, the regression note

| # | Where | Arabic | Meaning in English | ok / correction |
|---|---|---|---|---|
| 1 | `report/text.ts:232` | كُتبت لخلل وُجد في: | Written for a bug found in: |  |
| 2 | `report/text.ts:234` | نجح هذا الفحص بينما الخلل مُعلَّم بأنه لا يزال موجودًا: فهو لا يكشف الخلل الذي كُتب من أجله. | This check passed while the bug is marked as still present: it does not catch the bug it was written for. |  |
| 3 | `report/text.ts:246` | ملاحظات الذكاء الاصطناعي (استشارية) | Advisory AI findings |  |
| 4 | `report/text.ts:252` | لم تُستخدم طبقة الذكاء الاصطناعي في هذا التقرير. لم تُرسل أي صورة إلى أي نموذج. | The AI layer was not used for this report. No picture was sent to any model. |  |
| 5 | `report/text.ts:256`<br>`dashboard/ui/app.ts:280` | الشخصية | Persona |  |
| 6 | `report/text.ts:263` | صغير | small |  |
| 7 | `report/text.ts:264` | عادي | normal |  |
| 8 | `report/text.ts:265` | كبير | large |  |
| 9 | `report/text.ts:266` | الأكبر | largest |  |
| 10 | `report/text.ts:282` |  (الخط الافتراضي للمتصفح ${persona.textSizePixels} px؛ النص ذو الحجم الثابت بالبكسل لا يتبع هذا الحجم) | (the browser's default text is N px; text with a fixed pixel size does not follow it) |  |
| 11 | `report/text.ts:290` | ${persona.id}: الشاشة ${screen} (e.g. phone-small: الشاشة 360x640 at 2x) | <persona id>: the screen WxH at Sx |  |
| 12 | `report/text.ts:291` | العربية / الإنجليزية | Arabic / English (the persona's language, one of the two) |  |
| 13 | `report/text.ts:292` | حجم النص <صغير/عادي/كبير/الأكبر> (rows 6 to 9) + the pixel note of row 10 | text size <size>, with the pixel note above when it was read |  |
| 14 | `report/text.ts:293` | الوضع الداكن | dark mode |  |
| 15 | `report/text.ts:294` | الوضع الداكن، الشاشة…، العربية، حجم النص… | (the parts of rows 11 to 14 joined with the Arabic comma «،» into one sentence) |  |

## B. The AI layer's own texts (the advisory label, categories, the disclosure lines)

| # | Where | Arabic | Meaning in English | ok / correction |
|---|---|---|---|---|
| 16 | `ai/text.ts:11` | رأي من الذكاء الاصطناعي، للاستئناس فقط، وقد يخطئ وقد يختلف في المرة القادمة | Advisory AI opinion: may be wrong and may differ next time |  |
| 17 | `ai/text.ts:17`<br>`dashboard/ui/app.ts:162` | قطع أو تداخل في النص | Cut off or overlapping |  |
| 18 | `ai/text.ts:18`<br>`dashboard/ui/app.ts:163` | نص غير مترجم | Not translated |  |
| 19 | `ai/text.ts:19`<br>`dashboard/ui/app.ts:164` | خلل في التخطيط | Layout breaks |  |
| 20 | `ai/text.ts:20`<br>`dashboard/ui/app.ts:165` | صياغة مربكة | Confusing wording |  |
| 21 | `ai/text.ts:21`<br>`dashboard/ui/app.ts:166` | طريق مسدود | Dead end |  |
| 22 | `ai/text.ts:22`<br>`dashboard/ui/app.ts:167` | أخرى | Other |  |
| 23 | `ai/text.ts:27`<br>`dashboard/ui/app.ts:245` | لم يذكر النموذج شيئًا عن هذه الصورة. هذا ليس فحصًا. | The model reported nothing on this picture. That is not a check. |  |
| 24 | `ai/text.ts:34` | يعمل على هذا الجهاز | ran on this machine |  |
| 25 | `ai/text.ts:35`<br>`dashboard/ui/app.ts:273` | خدمة مستضافة | a hosted service |  |
| 26 | `ai/text.ts:39` | ${n} ملاحظات استبعدها الفريق | ${n} findings dismissed by the team |  |
| 27 | `ai/text.ts:45` | عدد الصور المرسلة إلى النموذج: ${n} | Pictures sent to the model: ${n} |  |
| 28 | `ai/text.ts:51` | إجابات تعذر استخدامها: ${n} | Answers that could not be used: ${n} |  |
| 29 | `ai/text.ts:57` | صور لم تُرسل: ${n} | Pictures not sent: ${n} |  |
| 30 | `ai/text.ts:63` | توقفت القراءة مبكرًا: ${why} | Reading stopped early: ${why} |  |
| 31 | `ai/text.ts:69` | الصور موجودة في مجلد الأدلة بجانب هذا الملف. | The pictures are in the evidence folder beside this file. |  |

## C. The dashboard

| # | Where | Arabic | Meaning in English | ok / correction |
|---|---|---|---|---|
| 32 | `dashboard/ui/app.ts:147` | ناجح | Passed |  |
| 33 | `dashboard/ui/app.ts:148` | فاشل | Failed |  |
| 34 | `dashboard/ui/app.ts:149` | لا ينطبق | Not applicable |  |
| 35 | `dashboard/ui/app.ts:150` | تعذّر الاختبار | Could not test |  |
| 36 | `dashboard/ui/app.ts:151` | الخريطة قديمة | Map stale |  |
| 37 | `dashboard/ui/app.ts:170` | كُتب رقم تواصل قبل هذه الصورة | A contact detail had been typed |  |
| 38 | `dashboard/ui/app.ts:171` | الصورة أكبر من الحد | Larger than the size limit |  |
| 39 | `dashboard/ui/app.ts:172` | بلغ الحد الأقصى | A cap was reached |  |
| 40 | `dashboard/ui/app.ts:173` | استبعدها الفريق | Dismissed by the team |  |
| 41 | `dashboard/ui/app.ts:174` | تعذّرت قراءتها | Could not be read |  |
| 42 | `dashboard/ui/app.ts:177` | لوحة ميّار | Meyar dashboard |  |
| 43 | `dashboard/ui/app.ts:178` | للقراءة فقط، على جهازك فقط | Read only, on this machine only |  |
| 44 | `dashboard/ui/app.ts:179` | English | العربية |  |
| 45 | `dashboard/ui/app.ts:180` | إظهار خريطة الضغطات | Show press heat |  |
| 46 | `dashboard/ui/app.ts:181` | إخفاء خريطة الضغطات | Hide press heat |  |
| 47 | `dashboard/ui/app.ts:182` | التشغيلات | Runs |  |
| 48 | `dashboard/ui/app.ts:184` | اختر تشغيلًا واحدًا، أو اثنين للمقارنة بينهما جنبًا إلى جنب. | Choose one run, or two to see them side by side. |  |
| 49 | `dashboard/ui/app.ts:187` | لا توجد تشغيلات. | No runs were found. |  |
| 50 | `dashboard/ui/app.ts:188` | خريطة الشاشات | Map of screens |  |
| 51 | `dashboard/ui/app.ts:190` | كل بطاقة صفحة وصل إليها التشغيل. الخط يُظهر مسار كل تشغيل. | Each card is a page the run reached. A line shows the path of each run. |  |
| 52 | `dashboard/ui/app.ts:194` | هذا التشغيل بلا سجل مسار، فلا توجد خريطة ولا خريطة ضغطات. | This run has no path record, so there is no map or heat. |  |
| 53 | `dashboard/ui/app.ts:197` | لا توجد صورة | no picture |  |
| 54 | `dashboard/ui/app.ts:198` | اختر تشغيلًا. | Choose a run. |  |
| 55 | `dashboard/ui/app.ts:199` | جارٍ التحميل… | Loading… |  |
| 56 | `dashboard/ui/app.ts:201` | تعذّر تحميل البيانات من الخادم المحلي. | The local server could not be read. |  |
| 57 | `dashboard/ui/app.ts:204` | الشاشة | Screen |  |
| 58 | `dashboard/ui/app.ts:206` | اختر بطاقة لرؤية فحوصاتها وصورتها. | Choose a card to see its checks and picture. |  |
| 59 | `dashboard/ui/app.ts:209` | الرحلات | Journeys |  |
| 60 | `dashboard/ui/app.ts:210` | الصورة | Picture |  |
| 61 | `dashboard/ui/app.ts:212` | كان رقم تواصل قد كُتب عندما التُقطت هذه الصورة؛ لا تُرسل إلى أي نموذج. | A contact detail had been typed when this picture was taken; it is never sent to a model. |  |
| 62 | `dashboard/ui/app.ts:215` | الضغطات على هذه الشاشة | Presses on this screen |  |
| 63 | `dashboard/ui/app.ts:216` | بموضع | located |  |
| 64 | `dashboard/ui/app.ts:217` | بلا موضع | no position |  |
| 65 | `dashboard/ui/app.ts:218` | مرفوضة | refused |  |
| 66 | `dashboard/ui/app.ts:219` | فاشلة | failed |  |
| 67 | `dashboard/ui/app.ts:221` | لا توجد ضغطات بموضع على هذه الصورة. | No located presses on this picture. |  |
| 68 | `dashboard/ui/app.ts:225` | لا يُعرف حجم الصورة، فلا تُرسم الخريطة. | The picture size is unknown, so no heat is drawn. |  |
| 69 | `dashboard/ui/app.ts:229` | فحوصات الشيفرة (يقررها الكود من قيم مقيسة) | Code checks (decided by code from measured values) |  |
| 70 | `dashboard/ui/app.ts:233` | لا فحص مرتبط بهذه الشاشة بصورة محفوظة. كل الفحوص في القائمة الكاملة أدناه. | No check is tied to this screen by a kept photo. Every check is in the full list below. |  |
| 71 | `dashboard/ui/app.ts:237` | رأي الذكاء الاصطناعي (استشاري، ليس نتيجة) | AI opinion (advisory, not a result) |  |
| 72 | `dashboard/ui/app.ts:241` | لم يُشغَّل الذكاء الاصطناعي على هذا التشغيل. | The AI layer was not run on this run. |  |
| 73 | `dashboard/ui/app.ts:249` | لا ملاحظات للنموذج على هذه الصورة. | The model has no findings on this picture. |  |
| 74 | `dashboard/ui/app.ts:252` | يتعلق بالقاعدة | Relates to rule |  |
| 75 | `dashboard/ui/app.ts:253` | كل الفحوص | All checks |  |
| 76 | `dashboard/ui/app.ts:254` | المتوقع | expected |  |
| 77 | `dashboard/ui/app.ts:255` | المقيس | measured |  |
| 78 | `dashboard/ui/app.ts:256` | الأهمية | Severity |  |
| 79 | `dashboard/ui/app.ts:257` | مانع | Blocker |  |
| 80 | `dashboard/ui/app.ts:258` | نصيحة | Advice |  |
| 81 | `dashboard/ui/app.ts:259` | قواعد اختلفت نتيجتها | Rules whose result differs |  |
| 82 | `dashboard/ui/app.ts:260` | لا فرق في النتائج بين التشغيلين. | The two runs have the same results. |  |
| 83 | `dashboard/ui/app.ts:262` | لا تُدمج نتائج الشخصيات المختلفة في رقم واحد. | Results of different personas are never merged into one number. |  |
| 84 | `dashboard/ui/app.ts:265` | ما أُرسل إلى نموذج | What was sent to a model |  |
| 85 | `dashboard/ui/app.ts:267` | لم تُرسل أي صورة إلى نموذج لهذا التشغيل. | No picture was sent to a model for this run. |  |
| 86 | `dashboard/ui/app.ts:270` | النموذج | Model |  |
| 87 | `dashboard/ui/app.ts:271` | مكان التشغيل | Runs |  |
| 88 | `dashboard/ui/app.ts:272` | على هذا الجهاز | on this machine |  |
| 89 | `dashboard/ui/app.ts:274` | الصور المرسلة | Pictures sent |  |
| 90 | `dashboard/ui/app.ts:275` | صور لم تُرسل | Pictures not sent |  |
| 91 | `dashboard/ui/app.ts:276` | إجابات تعذّر استخدامها | Answers that could not be used |  |
| 92 | `dashboard/ui/app.ts:277` | توقفت القراءة مبكرًا | Reading stopped early |  |
| 93 | `dashboard/ui/app.ts:278` | وقت الطلب | Asked at |  |
| 94 | `dashboard/ui/app.ts:279` | لا فحوص بهذه النتيجة. | No checks with this result. |  |
| 95 | `dashboard/ui/app.ts:281` | الدرجة | Score |  |
| 96 | `dashboard/ui/app.ts:282` | انتهى الوقت قبل اكتمال التشغيل | Ran out of time before finishing |  |
| 97 | `dashboard/ui/app.ts:283` | بايت | bytes |  |
| 98 | `dashboard/ui/app.ts:284` | المنصة | Platform |  |

## D. Other product strings

| # | Where | Arabic | Meaning in English | ok / correction |
|---|---|---|---|---|
| 99 | `packages/checks/src/ai/findings.ts:158` | قرأ الصور <name> (واجهة <via>)، <where>، على <host>. | Read the pictures with <name> (interface <via>), <where>, on <host>. (the disclosure sentence of the report's AI section) |  |
| 100 | `packages/checks/src/dashboard/page.ts:17` | تحتاج هذه الصفحة إلى جافاسكربت لرسم الخريطة، ولا ترسل أي طلب خارج هذا الجهاز. | This page needs JavaScript to draw the map. It makes no request outside this machine. (shown only when scripts are off) |  |
| 101 | `packages/checks/src/cli/rules.ts`, `cli/personas.ts` | نعم | yes (accepted as the answer to an approval prompt, with `yes` and `y`) |  |

## E. The demo store and the demo app (test fixtures; they show what a real app might say)

| # | Where | Arabic | Meaning in English | ok / correction |
|---|---|---|---|---|
| 102 | `fixtures/demo-app/.../strings.xml:30` | رسوم التوصيل إلى العنوان المحدد | Delivery fee to the chosen address |  |
| 103 | `fixtures/demo-app/.../strings.xml:31`, `fixtures/demo-store/src/pages/help.ts:15,20` | مساعدة الطلب | Order help |  |
| 104 | `fixtures/demo-app/.../strings.xml:32`, `fixtures/demo-store/src/pages/help.ts:21` | إذا واجهت مشكلة في طلبك، يمكنك الرجوع إلى سلتك أو إلى الصفحة الرئيسية لمتابعة التسوق. | If you have a problem with your order, you can go back to your cart or to the home page to keep shopping. |  |
| 105 | `fixtures/demo-app/.../strings.xml:33`, `help.ts:24` | العودة إلى السلة | Back to the cart |  |
| 106 | `fixtures/demo-app/.../strings.xml:34`, `help.ts:24` | الرئيسية | Home |  |

## F. The agent route (amendment A1: the pictures are read by an agent)

| # | Where | Arabic | Meaning in English | ok / correction |
|---|---|---|---|---|
| 107 | `ai/text.ts:81` | على هذا الجهاز | on this machine (`AGENT_WHERE`, when `where` is local) |  |
| 108 | `ai/text.ts:82` | في مكان آخر | elsewhere (`AGENT_WHERE`, when `where` is hosted) |  |
| 109 | `ai/text.ts:86` | لم يرسل معيار شيئًا ولا يستطيع التحقق من النموذج الذي قرأ كل صورة. | Meyar sent nothing and cannot check which model read which picture. (`AGENT_NOTHING_SENT`; the dashboard's `agentNothingSent`, row 117, is the same text) |  |
| 110 | `ai/text.ts:92`<br>`ai/findings.ts:96`<br>`ai/findings.ts:206` | قرأها وكيل برمجي. | Read by an agent. (`AGENT_LABEL_SUFFIX`, added after the advisory label of a finding) |  |
| 111 | `ai/text.ts:98`<br>`ai/findings.ts:210` | عدد الصور التي قرأها وكيل برمجي: ${n} | Pictures read by an agent: ${n} (`PICTURES_READ`) |  |
| 112 | `ai/text.ts:104`<br>`ai/findings.ts:218` | صور لم تُدرج للوكيل: ${n} | Pictures not listed for the agent: ${n} (`NOT_LISTED`) |  |
| 113 | `ai/text.ts:110`<br>`ai/findings.ts:227` | ${n} إجابة أُسقطت: ليست في القائمة أو تغيّرت صورتها أو تكررت أو لم تصلح. | ${n} answer(s) dropped: not on the list, changed, repeated or unusable. (`AGENT_DROPPED`) |  |
| 114 | `ai/text.ts:121`<br>`ai/findings.ts:174` | قرأها وكيل برمجي أعلن أنه ${name} (${where}). لم يرسل معيار شيئًا ولا يستطيع التحقق من النموذج الذي قرأ كل صورة. | Read by an agent, declared as ${name} (${where}). Meyar sent nothing and cannot check which model read which picture. (`AGENT_MODEL_LINE`, the model line of the report) |  |
| 115 | `dashboard/ui/app.ts:285` | الصور التي قرأها الوكيل | Pictures read by the agent (`sentCountAgent`) |  |
| 116 | `dashboard/ui/app.ts:287` | صور لم تُدرج | Pictures not listed (`notSentAgent`) |  |
| 117 | `dashboard/ui/app.ts:289` | لم يرسل معيار شيئًا ولا يستطيع التحقق من النموذج الذي قرأ كل صورة. | Meyar sent nothing and cannot check which model read which picture. (`agentNothingSent`; the same text as row 109) |  |

## G. Read in place

- **`CONTRIBUTING.ar.md`, lines 106 to 156**, the section «طبقة الذكاء الاصطناعي الاختيارية» (five rules for a contributor), and
  the new sentences in rule 4 about the visual switches of the demo app. It is long prose; read it in the file and send
  corrections as `line: new wording`.
- **`docs/ai.md`** is English only. The only Arabic word in it is the accepted answer «نعم». If you want an Arabic version of
  it, say so: it is a new document, not a review.

## H. Production runs of an app (spec 006)

| # | Where | Arabic | Meaning in English | ok / correction |
|---|---|---|---|---|
| 118 | `packages/checks/src/report/text.ts:326` | الخادم (إنتاج، للقراءة فقط) | Backend (production, read-only) (`backendLabelProduction`, read_only) |  |
| 119 | `packages/checks/src/report/text.ts:327` | الخادم (إنتاج، كامل) | Backend (production, full) (`backendLabelProduction`, full) |  |
| 120 | `packages/checks/src/report/text.ts:332` | اختُبر التطبيق على خادم الإنتاج الفعلي (${url})، الذي أكدتَ في ${date} أنه خادم إنتاج، بوضع القراءة فقط: فتح معيار الشاشات وقرأها ولم يضغط على أي شيء يضيف أو يحفظ أو يرسل. لا يراقب معيار حركة الشبكة للتطبيق ولا يقيّدها، لذلك لا يستطيع أن يخبرك بما أرسله التطبيق نفسه. | The app was tested against its PRODUCTION backend (${url}), which you confirmed on ${date}, in read-only mode: Meyar opened and read screens and pressed nothing that adds, saves or sends. Meyar does not observe or limit the app's network traffic, so it cannot tell you what the app itself sent. (`backendStatementProduction`, read_only) |  |
| 121 | `packages/checks/src/report/text.ts:336` | اختُبر التطبيق على خادم الإنتاج الفعلي (${url})، الذي أكدتَ في ${date} أنه خادم إنتاج، بالرحلات التي وافقتَ عليها. لا يدفع معيار ولا يطلب أبدًا ولا يرسل أي نموذج، لكنه أضاف منتجات إلى سلة الحساب التجريبي الذي جهّزتَه. لا يراقب معيار حركة الشبكة للتطبيق ولا يقيّدها: ما أرسله تطبيقك إلى الإنتاج عليك أنت أن تتحقق منه. | The app was tested against its PRODUCTION backend (${url}), which you confirmed on ${date}, with the journeys you approved. Meyar never pays or orders and never submits a form, but it added items to the cart of the test account you prepared. Meyar does not observe or limit the app's network traffic: what your app sent to production is yours to check. (`backendStatementProduction`, full) |  |
| 122 | `packages/checks/src/dashboard/ui/app.ts:304` | إنتاج · للقراءة فقط | Production · read-only (`productionReadOnly`, beside the run's name) |  |
| 123 | `packages/checks/src/dashboard/ui/app.ts:305` | إنتاج · كامل | Production · full (`productionFull`, beside the run's name) |  |

## I. Exploring a store (spec 007)

Rows 124 to 271 are the explorer's report and summary (`explore/text.ts`). Rows 272 to 284 are the words the explorer
reads in a link's name: a link whose name holds one is never opened while looking around, so a missing or wrong word
changes what is opened, not only what is shown. Row 285 is the interview's accepted answers; row 286 is the note under each element not found. `ai/text.ts` has no new
Arabic string.

| # | Where | Arabic | Meaning in English | ok / correction |
|---|---|---|---|---|
| 124 | `packages/checks/src/explore/text.ts:20` | استكشاف المتجر | Exploration (`EXPLORATION_TITLE`) |  |
| 125 | `packages/checks/src/explore/text.ts:23` | تسجيل الدخول | Sign in (`PAGE_KIND_LABEL, sign_in`) |  |
| 126 | `packages/checks/src/explore/text.ts:24` | إتمام الشراء | Checkout (`PAGE_KIND_LABEL, checkout`) |  |
| 127 | `packages/checks/src/explore/text.ts:25` | السلة | Cart (`PAGE_KIND_LABEL, cart`) |  |
| 128 | `packages/checks/src/explore/text.ts:26` | صفحة المنتج | Product (`PAGE_KIND_LABEL, product`) |  |
| 129 | `packages/checks/src/explore/text.ts:27` | صفحة الفئة | Category (`PAGE_KIND_LABEL, category`) |  |
| 130 | `packages/checks/src/explore/text.ts:28` | البحث | Search (`PAGE_KIND_LABEL, search`) |  |
| 131 | `packages/checks/src/explore/text.ts:29` | الصفحة الرئيسية | Home (`PAGE_KIND_LABEL, home`) |  |
| 132 | `packages/checks/src/explore/text.ts:30` | صفحة أخرى | Other (`PAGE_KIND_LABEL, other`) |  |
| 133 | `packages/checks/src/explore/text.ts:34` | مقترح | Proposed (`ELEMENT_STATUS_LABEL, proposed`) |  |
| 134 | `packages/checks/src/explore/text.ts:35` | تعادل | Tie (`ELEMENT_STATUS_LABEL, tie`) |  |
| 135 | `packages/checks/src/explore/text.ts:36` | لم يُعثر عليه | Not found (`ELEMENT_STATUS_LABEL, not_found`) |  |
| 136 | `packages/checks/src/explore/text.ts:37` | لم يُبحث عنه | Not looked for (`ELEMENT_STATUS_LABEL, not_looked_for`) |  |
| 137 | `packages/checks/src/explore/text.ts:38` | لم يُوصَل إليه | Not reached (`ELEMENT_STATUS_LABEL, not_reached`) |  |
| 138 | `packages/checks/src/explore/text.ts:42` | خارج موقع المتجر | Outside the store's site (`SKIP_REASON_LABEL, off_site`) |  |
| 139 | `packages/checks/src/explore/text.ts:44` | رابط إجراء (إضافة إلى السلة أو حذف أو تسجيل خروج) | An action link (adds to the cart, deletes, or signs out) (`SKIP_REASON_LABEL, action`) |  |
| 140 | `packages/checks/src/explore/text.ts:47` | يمنعه ملف robots.txt | Blocked by the robots file (`SKIP_REASON_LABEL, robots`) |  |
| 141 | `packages/checks/src/explore/text.ts:49` | صفحة بلغة لم تُختر للاستكشاف | A page in a language not chosen for the exploration (`SKIP_REASON_LABEL, language`) |  |
| 142 | `packages/checks/src/explore/text.ts:52` | ضمن المسارات التي استثناها المشروع | On the project's never-follow list (`SKIP_REASON_LABEL, never`) |  |
| 143 | `packages/checks/src/explore/text.ts:53` | نسخة أخرى من صفحة سبق فتحها | Another copy of a page already opened (`SKIP_REASON_LABEL, variant`) |  |
| 144 | `packages/checks/src/explore/text.ts:55` | اكتمل عدد الصفحات من هذا النوع | Enough pages of this kind were already opened (`SKIP_REASON_LABEL, kind_full`) |  |
| 145 | `packages/checks/src/explore/text.ts:58` | انتهى عدد الصفحات المسموح به | The page budget ran out (`SKIP_REASON_LABEL, budget`) |  |
| 146 | `packages/checks/src/explore/text.ts:59` | انتهى الوقت المسموح به | The time limit ran out (`SKIP_REASON_LABEL, time_cap`) |  |
| 147 | `packages/checks/src/explore/text.ts:60` | ملف للتنزيل وليس صفحة | A file to download, not a page (`SKIP_REASON_LABEL, file`) |  |
| 148 | `packages/checks/src/explore/text.ts:64` | ملاحظات عن المتجر (ليست فحوصًا) | Store findings (not checks) (`STORE_FINDINGS_TITLE`) |  |
| 149 | `packages/checks/src/explore/text.ts:73` | العربية | English (`LANGUAGE_NAME`) |  |
| 150 | `packages/checks/src/explore/text.ts:78` | هذا تقرير استكشاف وليس تقرير فحص: لا يحتوي على نتائج قواعد ولا على درجة. | This is an exploration report, not a run report: it holds no rule results and no score. (`EXPLORATION_NOTE`) |  |
| 151 | `packages/checks/src/explore/text.ts:86` | لا شيء | None (`NONE_LABEL`) |  |
| 152 | `packages/checks/src/explore/text.ts:88` | المتجر | Store (`STORE_LABEL`) |  |
| 153 | `packages/checks/src/explore/text.ts:89` | ملف المشروع | Project profile (`PROFILE_TITLE`) |  |
| 154 | `packages/checks/src/explore/text.ts:90` | الوضع | Mode (`MODE_LABEL`) |  |
| 155 | `packages/checks/src/explore/text.ts:91` | المرحلة | Stage (`STAGE_LABEL`) |  |
| 156 | `packages/checks/src/explore/text.ts:92` | المنصة | Platform (`PLATFORM_LABEL`) |  |
| 157 | `packages/checks/src/explore/text.ts:93` | الحزمة | Pack (`PACK_LABEL`) |  |
| 158 | `packages/checks/src/explore/text.ts:94` | الإصدار | Version (`VERSION_LABEL`) |  |
| 159 | `packages/checks/src/explore/text.ts:95` | بدأ | Started (`STARTED_LABEL`) |  |
| 160 | `packages/checks/src/explore/text.ts:96` | الوقت المستغرق | Time used (`TIME_USED_LABEL`) |  |
| 161 | `packages/checks/src/explore/text.ts:98` | ${seconds} ثانية | ${seconds} seconds (`TIME_USED`) |  |
| 162 | `packages/checks/src/explore/text.ts:103` | بناء | Builder (`MODE_VALUE, builder`) |  |
| 163 | `packages/checks/src/explore/text.ts:104` | تدقيق | Audit (`MODE_VALUE, audit`) |  |
| 164 | `packages/checks/src/explore/text.ts:105` | بحث | Research (`MODE_VALUE, research`) |  |
| 165 | `packages/checks/src/explore/text.ts:106` | مراقبة | Monitor (`MODE_VALUE, monitor`) |  |
| 166 | `packages/checks/src/explore/text.ts:110` | نموذج أولي | Prototype (`STAGE_VALUE, prototype`) |  |
| 167 | `packages/checks/src/explore/text.ts:111` | قبل الإطلاق | Before launch (`STAGE_VALUE, pre_launch`) |  |
| 168 | `packages/checks/src/explore/text.ts:112` | مباشر | Live (`STAGE_VALUE, live`) |  |
| 169 | `packages/checks/src/explore/text.ts:116` | الويب | Web (`PLATFORM_VALUE, web`) |  |
| 170 | `packages/checks/src/explore/text.ts:117` | أندرويد | Android (`PLATFORM_VALUE, android`) |  |
| 171 | `packages/checks/src/explore/text.ts:118` | آي أو إس | iOS (`PLATFORM_VALUE, ios`) |  |
| 172 | `packages/checks/src/explore/text.ts:121` | التفضيلات | Preferences (`PREFERENCES_TITLE`) |  |
| 173 | `packages/checks/src/explore/text.ts:122` | القيمة | Value (`PREFERENCE_VALUE_LABEL`) |  |
| 174 | `packages/checks/src/explore/text.ts:123` | المصدر | Source (`SOURCE_LABEL`) |  |
| 175 | `packages/checks/src/explore/text.ts:126` | الاهتمامات | Interests (`PREFERENCE_LABEL, interests`) |  |
| 176 | `packages/checks/src/explore/text.ts:127` | اللغات | Languages (`PREFERENCE_LABEL, languages`) |  |
| 177 | `packages/checks/src/explore/text.ts:128` | السلة | Cart (`PREFERENCE_LABEL, cart`) |  |
| 178 | `packages/checks/src/explore/text.ts:129` | عدد الصفحات | Pages (`PREFERENCE_LABEL, pages`) |  |
| 179 | `packages/checks/src/explore/text.ts:130` | عدد الصفحات لكل نوع | Pages per kind (`PREFERENCE_LABEL, per_kind`) |  |
| 180 | `packages/checks/src/explore/text.ts:131` | الحد الزمني بالدقائق | Time limit in minutes (`PREFERENCE_LABEL, max_minutes`) |  |
| 181 | `packages/checks/src/explore/text.ts:132` | ابدأ بهذه الروابط | Visit these first (`PREFERENCE_LABEL, first`) |  |
| 182 | `packages/checks/src/explore/text.ts:133` | لا تتبعها أبدًا | Never follow (`PREFERENCE_LABEL, never`) |  |
| 183 | `packages/checks/src/explore/text.ts:137` | محفوظ في الإعدادات | Kept from the config (`PREFERENCE_SOURCE_LABEL, kept`) |  |
| 184 | `packages/checks/src/explore/text.ts:138` | من خيار في سطر الأوامر | From a command-line option (`PREFERENCE_SOURCE_LABEL, option`) |  |
| 185 | `packages/checks/src/explore/text.ts:139` | القيمة الافتراضية | The default (`PREFERENCE_SOURCE_LABEL, default`) |  |
| 186 | `packages/checks/src/explore/text.ts:143` | نعم | Yes (`CART_VALUE, yes`) |  |
| 187 | `packages/checks/src/explore/text.ts:144` | لا | No (`CART_VALUE, no`) |  |
| 188 | `packages/checks/src/explore/text.ts:147` | الصفحات التي فُتحت | Pages opened (`PAGES_TITLE`) |  |
| 189 | `packages/checks/src/explore/text.ts:148` | لم تُفتح أي صفحة | No page was opened (`NO_PAGES`) |  |
| 190 | `packages/checks/src/explore/text.ts:149` | الصفحة ${n} | Page ${n} (`PAGE_N`) |  |
| 191 | `packages/checks/src/explore/text.ts:150` | العنوان | Address (`ADDRESS_LABEL`) |  |
| 192 | `packages/checks/src/explore/text.ts:151` | عنوان الصفحة | Page title (`PAGE_TITLE_LABEL`) |  |
| 193 | `packages/checks/src/explore/text.ts:152` | التلميحات التي طابقت | Hints that matched (`HINTS_LABEL`) |  |
| 194 | `packages/checks/src/explore/text.ts:153` | اللغة | Language (`LANGUAGE_LABEL`) |  |
| 195 | `packages/checks/src/explore/text.ts:154` | الحاجز | Wall (`WALL_LABEL`) |  |
| 196 | `packages/checks/src/explore/text.ts:156` | طلب تسجيل الدخول | Sign-in wall (`WALL_VALUE, login`) |  |
| 197 | `packages/checks/src/explore/text.ts:157` | تحقق من الروبوت | Bot check (`WALL_VALUE, bot`) |  |
| 198 | `packages/checks/src/explore/text.ts:158` | رمز تحقق لمرة واحدة | One-time code (`WALL_VALUE, otp`) |  |
| 199 | `packages/checks/src/explore/text.ts:160` | صورة الصفحة | Picture of the page (`SCREEN_LINK`) |  |
| 200 | `packages/checks/src/explore/text.ts:161` | الصورة | Picture (`PICTURE_LABEL`) |  |
| 201 | `packages/checks/src/explore/text.ts:162` | لا توجد صورة | No picture (`NO_PICTURE`) |  |
| 202 | `packages/checks/src/explore/text.ts:164` | العناصر | Elements (`ELEMENTS_TITLE`) |  |
| 203 | `packages/checks/src/explore/text.ts:165` | مقارنة بالخريطة | Compared with the map (`COMPARED_LABEL`) |  |
| 204 | `packages/checks/src/explore/text.ts:167` | جديد | New (`COMPARED_VALUE, new`) |  |
| 205 | `packages/checks/src/explore/text.ts:168` | كما في الخريطة | Same as in the map (`COMPARED_VALUE, same`) |  |
| 206 | `packages/checks/src/explore/text.ts:169` | يختلف عن الخريطة | Different from the map (`COMPARED_VALUE, different`) |  |
| 207 | `packages/checks/src/explore/text.ts:171` | المرشح المختار | Chosen candidate (`CHOSEN_LABEL`) |  |
| 208 | `packages/checks/src/explore/text.ts:172` | لم يُختر مرشح | No candidate was chosen (`NO_CHOSEN`) |  |
| 209 | `packages/checks/src/explore/text.ts:173` | المرشحات الأخرى | Other candidates (`OTHERS_LABEL`) |  |
| 210 | `packages/checks/src/explore/text.ts:174` | طريقة الوصول إليه | How it is found (`FIND_LABEL`) |  |
| 211 | `packages/checks/src/explore/text.ts:175` | الترتيب في الصفحة | Order on the page (`ORDER_LABEL`) |  |
| 212 | `packages/checks/src/explore/text.ts:177` | بالدور | By role (`ORDER_VALUE, role`) |  |
| 213 | `packages/checks/src/explore/text.ts:178` | بعد نص | After a text (`ORDER_VALUE, after`) |  |
| 214 | `packages/checks/src/explore/text.ts:179` | بمحدد CSS | By CSS selector (`ORDER_VALUE, css`) |  |
| 215 | `packages/checks/src/explore/text.ts:182` | مختار | Chosen (`VERDICT_LABEL, chosen`) |  |
| 216 | `packages/checks/src/explore/text.ts:183` | تعادل | Tie (`VERDICT_LABEL, tie`) |  |
| 217 | `packages/checks/src/explore/text.ts:184` | مرفوض | Rejected (`VERDICT_LABEL, rejected`) |  |
| 218 | `packages/checks/src/explore/text.ts:186` | السبب | Why (`WHY_LABEL`) |  |
| 219 | `packages/checks/src/explore/text.ts:188` | يطابق أكثر من عنصر | More than one element matches (`CANDIDATE_WHY_LABEL, element_ambiguous`) |  |
| 220 | `packages/checks/src/explore/text.ts:189` | لم يُعثر على العنصر | The element was not found (`CANDIDATE_WHY_LABEL, element_not_found`) |  |
| 221 | `packages/checks/src/explore/text.ts:190` | نوع العنصر غير صحيح | The wrong kind of element (`CANDIDATE_WHY_LABEL, wrong_kind`) |  |
| 222 | `packages/checks/src/explore/text.ts:191` | يشبه عنصرًا آخر | Looks like another element (`CANDIDATE_WHY_LABEL, look_alike`) |  |
| 223 | `packages/checks/src/explore/text.ts:192` | يحتاج اختيارًا من المطوّر | Needs a choice by the developer (`CANDIDATE_WHY_LABEL, needs_a_choice`) |  |
| 224 | `packages/checks/src/explore/text.ts:193` | معطّل | Disabled (`CANDIDATE_WHY_LABEL, disabled`) |  |
| 225 | `packages/checks/src/explore/text.ts:194` | ترتيبه بعد المختار | Later in the order than the chosen one (`CANDIDATE_WHY_LABEL, lower_order`) |  |
| 226 | `packages/checks/src/explore/text.ts:196` | النص | Text (`CANDIDATE_TEXT_LABEL`) |  |
| 227 | `packages/checks/src/explore/text.ts:197` | ما بُحث عنه | What was looked for (`LOOKED_FOR_LABEL`) |  |
| 228 | `packages/checks/src/explore/text.ts:198` | الصفحات التي بُحث فيها | Pages searched (`LOOKED_ON_LABEL`) |  |
| 229 | `packages/checks/src/explore/text.ts:200` | سبب عدم البحث | Why it was not looked for (`NOT_LOOKED_FOR_LABEL`) |  |
| 230 | `packages/checks/src/explore/text.ts:207` | خارج اهتمامات المشروع | Outside the project's interests (`NOT_LOOKED_FOR_WHY, interest`) |  |
| 231 | `packages/checks/src/explore/text.ts:208` | السلة غير مسموحة | The cart is not allowed (`NOT_LOOKED_FOR_WHY, cart_not_allowed`) |  |
| 232 | `packages/checks/src/explore/text.ts:211` | لم تُفتح صفحة من نوع هذا العنصر | No page of this element's kind was opened (`NOT_REACHED_NOTE`) |  |
| 233 | `packages/checks/src/explore/text.ts:214` | القيم المقترحة | Proposed values (`SLOTS_TITLE`) |  |
| 234 | `packages/checks/src/explore/text.ts:217` | ملاحظات عن المتجر، وليست فحوصًا: لا لها نتيجة ولا تدخل في أي درجة. | Notes about the store, not checks: they have no result and no score. (`FINDINGS_NOTE`) |  |
| 235 | `packages/checks/src/explore/text.ts:221` | عنصر تحكم بلا اسم | A control with no name (`FINDING_KIND_LABEL, unnamed_control`) |  |
| 236 | `packages/checks/src/explore/text.ts:222` | سعر داخل صورة | A price inside a picture (`FINDING_KIND_LABEL, price_in_picture`) |  |
| 237 | `packages/checks/src/explore/text.ts:223` | محتوى داخل إطار | Content inside a frame (`FINDING_KIND_LABEL, in_frame`) |  |
| 238 | `packages/checks/src/explore/text.ts:224` | عنصر مغطّى | A covered element (`FINDING_KIND_LABEL, covered`) |  |
| 239 | `packages/checks/src/explore/text.ts:225` | روابط ليست روابط حقيقية | Links that are not real links (`FINDING_KIND_LABEL, links_not_links`) |  |
| 240 | `packages/checks/src/explore/text.ts:226` | يحتاج اختيارًا من المطوّر | Needs a choice by the developer (`FINDING_KIND_LABEL, needs_a_choice`) |  |
| 241 | `packages/checks/src/explore/text.ts:229` | الروابط التي لم تُتبع | Links not followed (`SKIPPED_TITLE`) |  |
| 242 | `packages/checks/src/explore/text.ts:230` | العدد حسب السبب | Count by reason (`SKIPPED_COUNTS_LABEL`) |  |
| 243 | `packages/checks/src/explore/text.ts:232` | أول الروابط التي لم تُتبع | The first links not followed (`SKIPPED_FIRST_LABEL`) |  |
| 244 | `packages/checks/src/explore/text.ts:235` | لم يُتخطَّ أي رابط | No link was skipped (`NO_SKIPPED`) |  |
| 245 | `packages/checks/src/explore/text.ts:237` | الضغطات | Presses (`PRESSES_TITLE`) |  |
| 246 | `packages/checks/src/explore/text.ts:239` | فتح | Open (`PRESS_LABEL, open`) |  |
| 247 | `packages/checks/src/explore/text.ts:240` | بحث | Search (`PRESS_LABEL, search`) |  |
| 248 | `packages/checks/src/explore/text.ts:241` | ترتيب | Sort (`PRESS_LABEL, sort`) |  |
| 249 | `packages/checks/src/explore/text.ts:242` | إضافة إلى السلة | Add to cart (`PRESS_LABEL, add_to_cart`) |  |
| 250 | `packages/checks/src/explore/text.ts:243` | إتمام الشراء | Checkout (`PRESS_LABEL, checkout`) |  |
| 251 | `packages/checks/src/explore/text.ts:244` | تعبئة بيانات التواصل | Fill in contact details (`PRESS_LABEL, fill_contact`) |  |
| 252 | `packages/checks/src/explore/text.ts:247` | المسارات | Journeys (`JOURNEYS_TITLE`) |  |
| 253 | `packages/checks/src/explore/text.ts:248` | لم يُسر على أي مسار | No journey was walked (`NO_WALKS`) |  |
| 254 | `packages/checks/src/explore/text.ts:249` | سار عليه الاستكشاف | Walked (`WALKED_YES`) |  |
| 255 | `packages/checks/src/explore/text.ts:250` | لم يُسر عليه | Not walked (`WALKED_NO`) |  |
| 256 | `packages/checks/src/explore/text.ts:252` | السلة غير مسموحة | The cart is not allowed (`WALK_WHY_LABEL, cart_not_allowed`) |  |
| 257 | `packages/checks/src/explore/text.ts:253` | لا توجد بيانات تواصل | No contact details (`WALK_WHY_LABEL, no_contact`) |  |
| 258 | `packages/checks/src/explore/text.ts:254` | لم يُعتمد المسار | The journey is not approved (`WALK_WHY_LABEL, not_approved`) |  |
| 259 | `packages/checks/src/explore/text.ts:255` | انتهى الوقت | The time limit ran out (`WALK_WHY_LABEL, time_cap`) |  |
| 260 | `packages/checks/src/explore/text.ts:257` | ${n} خطوة | ${n} steps (`STEPS_COUNT`) |  |
| 261 | `packages/checks/src/explore/text.ts:259` | توقف عند الخطوة ${n} | Stopped at step ${n} (`STOPPED_AT_STEP`) |  |
| 262 | `packages/checks/src/explore/text.ts:263` | العناصر المقترحة التي استُعملت | Proposed elements used (`USED_PROPOSED_LABEL`) |  |
| 263 | `packages/checks/src/explore/text.ts:267` | المسارات المقترحة | Proposed journeys (`PROPOSED_JOURNEYS_LABEL`) |  |
| 264 | `packages/checks/src/explore/text.ts:270` | مسارات لم تُقترح | Journeys not proposed (`NOT_PROPOSED_LABEL`) |  |
| 265 | `packages/checks/src/explore/text.ts:272` | ما الذي أوقف الاستكشاف | What stopped it (`STOPPED_TITLE`) |  |
| 266 | `packages/checks/src/explore/text.ts:274` | اكتمل الاستكشاف | The exploration finished (`STOPPED_BY, done`) |  |
| 267 | `packages/checks/src/explore/text.ts:275` | انتهى عدد الصفحات المسموح به | The page budget ran out (`STOPPED_BY, budget`) |  |
| 268 | `packages/checks/src/explore/text.ts:276` | انتهى الحد الزمني | The time limit ran out (`STOPPED_BY, time_cap`) |  |
| 269 | `packages/checks/src/explore/text.ts:277` | حاجز من المتجر | A wall from the store (`STOPPED_BY, wall`) |  |
| 270 | `packages/checks/src/explore/text.ts:278` | حدث خطأ | An error stopped it (`STOPPED_BY, error`) |  |
| 271 | `packages/checks/src/explore/text.ts:281` | انتهى | Finished (`FINISHED_LABEL`) |  |
| 272 | `packages/checks/src/safety/wordlists.ts:326` | تسجيل الخروج | sign out (`ACTION_LINK_WORDS`: a link whose name holds it is not opened) |  |
| 273 | `packages/checks/src/safety/wordlists.ts:327` | خروج | log out, exit (`ACTION_LINK_WORDS`: a link whose name holds it is not opened) |  |
| 274 | `packages/checks/src/safety/wordlists.ts:328` | حذف | delete (`ACTION_LINK_WORDS`: a link whose name holds it is not opened) |  |
| 275 | `packages/checks/src/safety/wordlists.ts:329` | إزالة | remove (`ACTION_LINK_WORDS`: a link whose name holds it is not opened) |  |
| 276 | `packages/checks/src/safety/wordlists.ts:330` | اشتراك | subscribe, subscription (`ACTION_LINK_WORDS`: a link whose name holds it is not opened) |  |
| 277 | `packages/checks/src/safety/wordlists.ts:331` | الاشتراك | the subscription, subscribe (`ACTION_LINK_WORDS`: a link whose name holds it is not opened) |  |
| 278 | `packages/checks/src/safety/wordlists.ts:332` | المفضلة | favourites, wishlist (`ACTION_LINK_WORDS`: a link whose name holds it is not opened) |  |
| 279 | `packages/checks/src/safety/wordlists.ts:333` | السلة | the cart (`ACTION_LINK_WORDS`: a link whose name holds it is not opened) |  |
| 280 | `packages/checks/src/safety/wordlists.ts:334` | الدفع | payment, pay (`ACTION_LINK_WORDS`: a link whose name holds it is not opened) |  |
| 281 | `packages/checks/src/safety/wordlists.ts:335` | إتمام الشراء | checkout (`ACTION_LINK_WORDS`: a link whose name holds it is not opened) |  |
| 282 | `packages/checks/src/safety/wordlists.ts:336` | تسجيل الدخول | sign in (`ACTION_LINK_WORDS`: a link whose name holds it is not opened) |  |
| 283 | `packages/checks/src/safety/wordlists.ts:337` | حسابي | my account (`ACTION_LINK_WORDS`: a link whose name holds it is not opened) |  |
| 284 | `packages/checks/src/safety/wordlists.ts:338` | طلباتي | my orders (`ACTION_LINK_WORDS`: a link whose name holds it is not opened) |  |
| 285 | `packages/checks/src/config/explore-interview.ts:75`<br>`packages/checks/src/config/explore-interview.ts:76` | نعم / لا | yes / no (the answers the cart question accepts, beside yes, y, no and n) |  |
| 286 | `packages/checks/src/explore/text.ts:201` | لا يقترح المستكشف أن العنصر غير موجود. أنت وحدك تؤكد غيابه، في meyar.map.json. | The explorer does not propose that the element is absent. Only you can confirm that it is, in meyar.map.json. (`NOT_FOUND_NOTE`, under each element not found) |  |

Read in place: **`packs/sa-commerce/explore.yaml`**, the Arabic words the explorer reads to tell a page's kind (home,
category, product, search, cart, checkout, sign-in) and to find each element. A word that a Saudi store does not use, or
a common one that is missing, makes the explorer miss a page or an element. Send corrections as `line: new wording`.

## J. Tracking and API checks (spec 008)

Rows 287 to 370 are the strings spec 008 added: the tracking reasons and the signals' texts in `report/text.ts`, the
signal labels in `measure.ts` and `dashboard/ui/app.ts`, and the two signal rules; rows 360 to 370 are the app
report's tracking sentences (`APP_TRACKING_TEXT`), added after the first list. Rows 287 to 296 are the demo store's
own strings (its consent banner, its delivery line, its payment choice); they are listed as in section E, and they
are fixture text. The consent words of `consent.accept` are not rows: they are read in place, below.

| # | Where | Arabic | Meaning in English | ok / correction |
|---|---|---|---|---|
| 287 | `fixtures/demo-store/src/api/delivery-estimate.ts:21,23` | الرياض | Riyadh (the demo's city in its delivery estimate) |  |
| 288 | `fixtures/demo-store/src/layout.ts:74` | ملفات تعريف الارتباط | cookies (the demo's consent banner, its `aria-label`) |  |
| 289 | `fixtures/demo-store/src/layout.ts:75` | يستخدم هذا المتجر ملفات تعريف الارتباط لحفظ سلة التسوق وتحسين تجربتك. | This store uses cookies to keep your shopping cart and to improve your experience. (the demo's consent banner text) |  |
| 290 | `fixtures/demo-store/src/layout.ts:76` | موافق | OK (the demo's consent banner, accept button) |  |
| 291 | `fixtures/demo-store/src/layout.ts:81` | قبول الكل | Accept all (the demo's consent banner, accept button) |  |
| 292 | `fixtures/demo-store/src/layout.ts:83` | رفض | Reject (the demo's consent banner, reject button) |  |
| 293 | `fixtures/demo-store/src/layout.ts:86` | اشترك في النشرة | Subscribe to the newsletter (a look-alike choice in the demo's consent banner) |  |
| 294 | `fixtures/demo-store/src/pages/product.ts:23` | التوصيل خلال ${days} أيام | Delivery within ${days} days (the demo's delivery line on the product page) |  |
| 295 | `fixtures/demo-store/src/traps.ts:89` | طريقة الدفع | Payment method (the legend of the demo's payment choice) |  |
| 296 | `fixtures/demo-store/src/traps.ts:90` | مدى | mada (the demo's payment choice, a Saudi card network) |  |
| 297 | `packages/checks/src/dashboard/ui/app.ts:358` | أخطاء وحدة التحكم | Console errors (`consoleErrors`, a dashboard label) |  |
| 298 | `packages/checks/src/dashboard/ui/app.ts:359` | طلبات تعذّرت قراءتها | Requests that could not be read (`unreadable`, a dashboard label) |  |
| 299 | `packages/checks/src/measure.ts:105` | أُرسل الطلب (1 نعم، 0 لا) | Call made (1 yes, 0 no) (`made`, the measured-value label) |  |
| 300 | `packages/checks/src/measure.ts:106` | حالة استجابة الطلب | Status of the call's answer (`status`) |  |
| 301 | `packages/checks/src/measure.ts:107` | زمن استجابة الطلب بالمللي ثانية | Time to answer, in milliseconds (`answer_ms`) |  |
| 302 | `packages/checks/src/measure.ts:109` | عدد الحقول الناقصة أو ذات النوع الخاطئ في الاستجابة | Fields missing or of the wrong type in the answer (`shape_errors`) |  |
| 303 | `packages/checks/src/measure.ts:112` | عدد الطلبات الفاشلة | Failed calls (`failed_calls`) |  |
| 304 | `packages/checks/src/measure.ts:113` | عدد أخطاء وحدة التحكم | Console errors (`console_errors`) |  |
| 305 | `packages/checks/src/measure.ts:114` | عدد مرات الإرسال | Times sent (`times`) |  |
| 306 | `packages/checks/src/measure.ts:116` | عدد القيم المطابقة للخطة (1 نعم، 0 لا) | Values matching the plan (1 yes, 0 no) (`matches`) |  |
| 307 | `packages/checks/src/measure.ts:119` | عدد مرات الإرسال قبل الموافقة | Times sent before consent (`before_consent`) |  |
| 308 | `packs/sa-commerce/rules/signals.console-errors.yaml:3` | لا تكتب الصفحة أي خطأ في وحدة التحكم أثناء الرحلة | The page writes no console error during a journey (the title of rule `signals.console-errors`) |  |
| 309 | `packs/sa-commerce/rules/signals.failed-calls.yaml:3` | لا يفشل أي طلب من الصفحة إلى خادم المتجر أثناء الرحلة | No call from the page to the store fails during a journey (the title of rule `signals.failed-calls`) |  |
| 310 | `packages/checks/src/report/text.ts:112` | تعذّر الوصول إلى صفحة الطلب، فلم تُرسل الخطوة الحدث المخطط له | The order page could not be reached, so the planned event was never sent (`REASON_TEXT`, `not_reachable_order`) |  |
| 311 | `packages/checks/src/report/text.ts:116` | تعذّر الوصول إلى النموذج، فلم تُرسل الخطوة الحدث المخطط له | The form could not be reached, so the planned event was never sent (`REASON_TEXT`, `not_reachable_form`) |  |
| 312 | `packages/checks/src/report/text.ts:120` | تعذّر الوصول إلى صفحة تسجيل الدخول، فلم تُرسل الخطوة الحدث المخطط له | The sign-in page could not be reached, so the planned event was never sent (`REASON_TEXT`, `not_reachable_sign_in`) |  |
| 313 | `packages/checks/src/report/text.ts:124` | يُرسل هذا الحدث من خادم المتجر، ولا يراه الفحص من المتصفح | This event is sent from the store's server, which the browser check cannot see (`REASON_TEXT`, `server_side`) |  |
| 314 | `packages/checks/src/report/text.ts:128` | لم يُرسل المتجر هذا الحدث أثناء الرحلة | The store sent no such event during the journey (`REASON_TEXT`, `no_occurrence`) |  |
| 315 | `packages/checks/src/report/text.ts:132` | لم تُعطَ الموافقة على التتبع، فلم يُرسل المتجر الحدث | Consent to tracking was not given, so the store did not send the event (`REASON_TEXT`, `consent_not_given`) |  |
| 316 | `packages/checks/src/report/text.ts:136` | توقفت الشبكة عن الاستجابة أثناء الزيارة، فلم تُسجَّل الطلبات التي تلتها | The network stopped answering during the visit, so the later requests were not recorded (`REASON_TEXT`, `network_latched`) |  |
| 317 | `packages/checks/src/report/text.ts:140` | وصل طلب تتبع إلى عنوانه المعروف، لكن تعذّر قراءته | A tracking request reached its known address, but could not be read (`REASON_TEXT`, `endpoint_unreadable`) |  |
| 318 | `packages/checks/src/report/text.ts:144` | لا ترسل هذه المنصة أحداثها من هذا النوع من الواجهات | This platform does not send its events from this kind of surface (`REASON_TEXT`, `platform_not_on_surface`) |  |
| 319 | `packages/checks/src/report/text.ts:148` | بلغ المسجِّل حدّه الأقصى، فسقطت بعض الإشارات وأُحصيت فقط | The recorder reached its cap, so some signals were dropped and only counted (`REASON_TEXT`, `signals_capped`) |  |
| 320 | `packages/checks/src/report/text.ts:471` | مأخوذ من المتجر (بيانات غير موثوقة) | Taken from the store (untrusted) (`SIGNALS_TEXT.frame`) |  |
| 321 | `packages/checks/src/report/text.ts:473` | نصوص أرسلتها طلبات المتجر نفسه. تُعرض كنص فقط، ولا تدخل في أي أمر منسوخ. | Text the store's own requests sent. It is shown as text only, and never goes into a copied prompt. (`SIGNALS_TEXT.frameNote`) |  |
| 322 | `packages/checks/src/report/text.ts:476` | الخطوة | Step (`SIGNALS_TEXT.step`) |  |
| 323 | `packages/checks/src/report/text.ts:477` | الاستدعاءات إلى المتجر | Calls to the store (`SIGNALS_TEXT.callsTitle`) |  |
| 324 | `packages/checks/src/report/text.ts:478` | لم يُسجَّل أي استدعاء إلى المتجر. | No call to the store was recorded. (`SIGNALS_TEXT.noCalls`) |  |
| 325 | `packages/checks/src/report/text.ts:479` | الحالة | Status (`SIGNALS_TEXT.status`) |  |
| 326 | `packages/checks/src/report/text.ts:480` | زمن الرد | Answer time (`SIGNALS_TEXT.answerTime`) |  |
| 327 | `packages/checks/src/report/text.ts:482` | حقول لم تطابق الشكل المتوقع | Fields that did not match the expected shape (`SIGNALS_TEXT.shapeFailed`) |  |
| 328 | `packages/checks/src/report/text.ts:487` | أُجيب | Answered (`SIGNALS_TEXT.outcome`, `answered`) |  |
| 329 | `packages/checks/src/report/text.ts:488` | فشل | Failed (`SIGNALS_TEXT.outcome`, `failed`) |  |
| 330 | `packages/checks/src/report/text.ts:489` | أُلغي | Cancelled (`SIGNALS_TEXT.outcome`, `cancelled`) |  |
| 331 | `packages/checks/src/report/text.ts:490` | رُفض | Refused (`SIGNALS_TEXT.outcome`, `refused`) |  |
| 332 | `packages/checks/src/report/text.ts:499` | استدعاءات المتجر: ${calls} أُرسلت، ${failed} فشلت؛ أخطاء وحدة التحكم: ${consoleErrors}. | Store calls: ${calls} made, ${failed} failed; console errors: ${consoleErrors}. (the terminal's line, `SIGNALS_TEXT.summary`) |  |
| 333 | `packages/checks/src/report/text.ts:524` | أحداث التتبع | Tracking events (`TRACKING_TEXT.block`) |  |
| 334 | `packages/checks/src/report/text.ts:524` | التتبع | Tracking (`TRACKING_TEXT.changed`, the heading of the comparison with the previous run) |  |
| 335 | `packages/checks/src/report/text.ts:572` | موجود | Present (`TRACKING_TEXT.present`) |  |
| 336 | `packages/checks/src/report/text.ts:573` | أسماء التعريف (القيم لا تُعرض) | Identifying names (values not shown) (`TRACKING_TEXT.identifying`) |  |
| 337 | `packages/checks/src/report/text.ts:574` | أسماء أخرى | Other names (`TRACKING_TEXT.otherNames`) |  |
| 338 | `packages/checks/src/report/text.ts:575` | المعاملات | Parameters (`TRACKING_TEXT.params`) |  |
| 339 | `packages/checks/src/report/text.ts:576` | لا شيء | None (`TRACKING_TEXT.none`) |  |
| 340 | `packages/checks/src/report/text.ts:577` | الموافقة | Consent (`TRACKING_TEXT.consent`) |  |
| 341 | `packages/checks/src/report/text.ts:580` | ممنوحة | Granted (`TRACKING_TEXT.consentValue`, `granted`) |  |
| 342 | `packages/checks/src/report/text.ts:581` | مرفوضة | Denied (`TRACKING_TEXT.consentValue`, `denied`) |  |
| 343 | `packages/checks/src/report/text.ts:582` | غير معروفة | Unknown (`TRACKING_TEXT.consentValue`, `unknown`) |  |
| 344 | `packages/checks/src/report/text.ts:583` | غير مذكورة | Not stated (`TRACKING_TEXT.consentValue`, `not_stated`) |  |
| 345 | `packages/checks/src/report/text.ts:585` | أُرسل إلى المنصة | Delivered to the platform (`TRACKING_TEXT.delivered`) |  |
| 346 | `packages/checks/src/report/text.ts:586` | محجوب | Blocked (`TRACKING_TEXT.blocked`) |  |
| 347 | `packages/checks/src/report/text.ts:587` | القيم التي أرسلها المتجر | Values the store sent (`TRACKING_TEXT.valuesTitle`) |  |
| 348 | `packages/checks/src/report/text.ts:575` | المعامل | Parameter (`TRACKING_TEXT.parameter`) |  |
| 349 | `packages/checks/src/report/text.ts:589` | المُرسل | Sent (`TRACKING_TEXT.sent`) |  |
| 350 | `packages/checks/src/report/text.ts:482` | المتوقع | Expected (`TRACKING_TEXT.expected`) |  |
| 351 | `packages/checks/src/report/text.ts:591` | حكم عليه | Decided by (`TRACKING_TEXT.decidedBy`) |  |
| 352 | `packages/checks/src/report/text.ts:575` | المعامل | Parameter (`TRACKING_TEXT.paramOf`, the heading of one parameter) |  |
| 353 | `packages/checks/src/report/text.ts:596` | محجوبة | Blocked (`TRACKING_TEXT.delivery.blocked`, the word in the summary) |  |
| 354 | `packages/checks/src/report/text.ts:598` | حُجبت طلبات التتبع، ولم يصل أي منها إلى المنصات. | The tracking requests were blocked, and none reached the platforms. (`TRACKING_TEXT.delivery.blocked`, the sentence) |  |
| 355 | `packages/checks/src/report/text.ts:499` | أُرسلت | Sent (`TRACKING_TEXT.delivery.sent`, the word in the summary) |  |
| 356 | `packages/checks/src/report/text.ts:605` | أُرسلت طلبات التتبع إلى المنصات. | The tracking requests were sent to the platforms. (`TRACKING_TEXT.delivery.sent`, the sentence) |  |
| 357 | `packages/checks/src/report/text.ts:610` | أرسلها التطبيق | Sent by the app (`TRACKING_TEXT.delivery.app_sent`, the word in the summary) |  |
| 358 | `packages/checks/src/report/text.ts:612` | أرسل التطبيق أحداث التتبع بنفسه. | The app sent its tracking events itself. (`TRACKING_TEXT.delivery.app_sent`, the sentence) |  |
| 359 | `packages/checks/src/report/text.ts:629` | التتبع: ${planned} حدثًا مخططًا، ${pass} ناجحًا، ${fail} فاشلًا، ${notTested} تعذّر اختبارها؛ ${recorded} حدثًا مسجّلًا، وطلباتها ${word}. | Tracking: ${planned} events planned, ${pass} pass, ${fail} fail, ${notTested} could not test; ${recorded} events recorded, their requests ${word}. (the terminal's tracking line, `TRACKING_TEXT.summary`; reworded in T050: the count is of events, not requests) |  |
| 360 | `packages/checks/src/report/text.ts:518` | الخادم التجريبي | Test backend (`APP_TRACKING_TEXT.sent`, the backend label) |  |
| 361 | `packages/checks/src/report/text.ts:520` | إنتاج، للقراءة فقط | Production, read-only (`APP_TRACKING_TEXT.sent`, the backend label) |  |
| 362 | `packages/checks/src/report/text.ts:521` | إنتاج، كامل | Production, full (`APP_TRACKING_TEXT.sent`, the backend label) |  |
| 363 | `packages/checks/src/report/text.ts:524` | أرسل التطبيق أحداث التتبع بنفسه، إلى الحساب الذي أُعدّ له هذا الإصدار (${label}). | The app sent its tracking events itself, to the account this build is set up for (${label}). (`APP_TRACKING_TEXT.sent`) |  |
| 364 | `packages/checks/src/report/text.ts:530` | احتاج سجلّ التتبع في التطبيق إلى إعدادين تصحيحيين، كتبهما Meyar في التطبيق لهذا التشغيل وحذفهما بعده. | The app's debug log needed two debug settings, which Meyar wrote to the app for this run and deleted after it. (`APP_TRACKING_TEXT.fallback`, iOS) |  |
| 365 | `packages/checks/src/report/text.ts:554` | لم يُشغَّل سجلّ التتبع في التطبيق، فلم تُقرأ أحداثه: ${reason}. | The app's debug log was not switched on, so the app's events were not read: ${reason}. (`APP_TRACKING_TEXT.refused`) |  |
| 366 | `packages/checks/src/report/text.ts:537` | الجهاز ليس محاكيًا | This device is not an emulator (`APP_TRACKING_TEXT.refused`, a reason) |  |
| 367 | `packages/checks/src/report/text.ts:541` | تعذّرت قراءة إعداد تصحيح في التطبيق | A debug setting of the app could not be read (`APP_TRACKING_TEXT.refused`, a reason) |  |
| 368 | `packages/checks/src/report/text.ts:545` | تعذّر ضبط إعداد تصحيح في التطبيق | A debug setting of the app could not be set (`APP_TRACKING_TEXT.refused`, a reason) |  |
| 369 | `packages/checks/src/report/text.ts:549` | تعذّر تشغيل سجلّ التطبيق على المحاكي | The app's log could not be started on the Simulator (`APP_TRACKING_TEXT.refused`, a reason) |  |
| 370 | `packages/checks/src/report/text.ts:560` | تعذّرت إعادة إعدادات التصحيح في التطبيق كما كانت: ${names}. | The app's debug settings could not be put back as they were: ${names}. (`APP_TRACKING_TEXT.restoreFailed`) |  |

Read in place: **`packs/sa-commerce/elements.yaml`**, the words of `consent.accept`: the accept words that the consent step
presses (lines 120 to 124: قبول، قبول الكل، موافق، أوافق، السماح بالكل) and the reject and settings words it must never
press (line 132: رفض، رفض الكل، إعدادات، تخصيص، إدارة). Send corrections as `line: new wording`.

## K. Research mode (spec 009)

Rows 371 to 510 are the Arabic strings of research mode (spec 009): the visit's words in `packages/checks/src/research/text.ts`
and the report's headings, field labels and terminal summary in `packages/checks/src/research/report.ts`
(`packages/checks/src/cli/research.ts` and `packages/checks/src/mcp/tools.ts` hold no Arabic text); rows 495 to 510 are the
stories step's messages and report labels, added after the first list. They were drafts written by
the tool. **The owner read every row and marked all 140 `ok` on 2026-12-12 (gate G2 passed), with no correction.**
A later correction is sent as `row: new wording`.

| # | Where | Arabic | Meaning in English | ok / correction |
|---|---|---|---|---|
| 371 | `packages/checks/src/research/text.ts:25` | مُلاحَظ من صفحات عامة بزيارة آلية | Observed from public pages by an automated visit (`RESEARCH_LABEL`, the label above every statement of the report) | ok |
| 372 | `packages/checks/src/research/text.ts:29` | زيارة بحثية | Research visit (`RESEARCH_TITLE`, the report's title) | ok |
| 373 | `packages/checks/src/research/text.ts:32` | موقع ليس لك | a site that is not yours (`NOT_YOUR_SITE`, under the title) | ok |
| 374 | `packages/checks/src/research/text.ts:38` | نص مأخوذ من الموقع، يُعرض كما هو ولا يُنفَّذ | Text taken from the site, shown as it is and never acted on (`UNTRUSTED_TEXT_NOTE`, under every list of copied site text) | ok |
| 375 | `packages/checks/src/research/text.ts:43` | لم يُوصَل إليه بتتبّع الروابط | not reached by following links (`NOT_REACHED`, a kind's word in the reach table and the summary) | ok |
| 376 | `packages/checks/src/research/text.ts:48` | لم تُحفَظ أي صور | no pictures were kept (`NO_PICTURES_KEPT`, instead of a page's picture) | ok |
| 377 | `packages/checks/src/research/text.ts:53` | هذا التقرير ليس استشارة قانونية. أنت وحدك المسؤول عن احترام شروط الموقع. | This report is not legal advice. You alone are responsible for respecting the site's terms. (`NOT_LEGAL_ADVICE`) | ok |
| 378 | `packages/checks/src/research/text.ts:58` | لا تُضِف ما كتبته الزيارة إلى git ولا تنشره. | Do not add what the visit writes to git, and do not publish it. (`DO_NOT_COMMIT_OR_PUBLISH`) | ok |
| 379 | `packages/checks/src/research/text.ts:63` | ملف robots ليس إذنًا؛ هو عُرف يتّبعه الزائر المهذّب. | A robots file is not permission; it is a convention a polite visitor follows. (`ROBOTS_NOT_PERMISSION`) | ok |
| 380 | `packages/checks/src/research/text.ts:68` | لا يحتوي هذا التقرير على نجاح أو إخفاق أو درجة، لأن الموقع ليس موقعك. | This report holds no pass, fail or score, because the site is not yours. (`NO_VERDICT_NOT_YOURS`) | ok |
| 381 | `packages/checks/src/research/text.ts:73` | لم تُطبَّق أي قاعدة من حزمة القواعد على هذا الموقع. | No rule of a pack was run against this site. (`NO_RULE_RUN`) | ok |
| 382 | `packages/checks/src/research/text.ts:79` | لم تُقرأ الصفحات خلف هذا الحاجز؛ وقد لا يكون باقي الموقع عامًا. | Pages behind this wall were not read; the rest of the site may not be public. (`WALL_NOTE`, under each wall) | ok |
| 383 | `packages/checks/src/research/text.ts:84` | إن كان هذا الموقع موقعك فالفحص العادي (meyar run) يعطيك القواعد الكاملة. | If this site is yours, an ordinary audit (meyar run) gives you the full rules. (`OWN_SITE_HINT`) | ok |
| 384 | `packages/checks/src/research/text.ts:89` | رأي نموذج، وليس نتيجة | A model's opinion, not a result (`STORIES_LABEL`, the heading of the model's notes) | ok |
| 385 | `packages/checks/src/research/text.ts:94` | تُحذف الصور عند انتهاء الزيارة. استعمل --keep-pictures للاحتفاظ بها. | Pictures are deleted when the visit ends. Use --keep-pictures to keep them. (`PICTURES_DELETED_NOTE`) | ok |
| 386 | `packages/checks/src/research/text.ts:199` | لم تُجرَ الزيارة داخل مشروع له ملف تعريف. | The visit did not run inside a project with a profile. (`profileLine`, when there is no profile) | ok |
| 387 | `packages/checks/src/research/text.ts:202` | ملف المشروع: ${profile} | Project profile: ${profile} (`profileLine`) | ok |
| 388 | `packages/checks/src/research/text.ts:209` | الموقع: ${domain} (وكل مضيف تحته) | Site: ${domain} (and every host under it) (`confirmationStatement`, line 1 of the six the terminal shows) | ok |
| 389 | `packages/checks/src/research/text.ts:210` | تفتح الزيارة البحثية الصفحات العامة لهذا الموقع مرة واحدة، بتتبّع روابطه فقط. | A research visit opens this site's public pages once, by following its own links. (`confirmationStatement`, line 2) | ok |
| 390 | `packages/checks/src/research/text.ts:211` | لا تضغط على شيء ولا تكتب شيئًا ولا تسجّل الدخول. | It presses nothing, types nothing and logs in nowhere. (`confirmationStatement`, line 3) | ok |
| 391 | `packages/checks/src/research/text.ts:212` | أنت وحدك المسؤول عن احترام شروط استخدام الموقع، وملف robots ليس إذنًا. | You alone are responsible for respecting the site's terms of use; a robots file is not permission. (`confirmationStatement`, line 4) | ok |
| 392 | `packages/checks/src/research/text.ts:213` | لا تُودِع ما تكتبه الزيارة في المستودع ولا تنشره. | Do not put what the visit writes in the repository, and do not publish it. (`confirmationStatement`, line 5) | ok |
| 393 | `packages/checks/src/research/text.ts:214` | يسري هذا الإقرار ${lapseDays} يومًا لهذا الموقع. | This confirmation holds for ${lapseDays} days for this site. (`confirmationStatement`, line 6) | ok |
| 394 | `packages/checks/src/research/text.ts:229` | اكتب نطاق الموقع للتأكيد (${domain}):  | Type the site's domain to confirm (${domain}): (`confirmationPrompt`, what the terminal asks for; the source ends with a space) | ok |
| 395 | `packages/checks/src/research/text.ts:236` | تم الإقرار. يسري حتى ${validUntil}. | Confirmed. It holds until ${validUntil}. (`confirmationWritten`) | ok |
| 396 | `packages/checks/src/research/text.ts:255` | زيارة بحثية إلى ${m.host} (موقع ليس لك). | Research visit to ${m.host} (a site that is not yours). (`firstMessage`, line 1 of the four the terminal shows) | ok |
| 397 | `packages/checks/src/research/text.ts:256` | صفحات عامة فقط؛ لا تضغط على شيء؛ تتبع ملف robots؛ حتى ${m.pages} صفحة أو ${m.minutes} دقائق، صفحة كل ${m.pauseSeconds} ثانية. | Public pages only; presses nothing; obeys robots.txt; up to ${m.pages} pages or ${m.minutes} minutes, one every ${m.pauseSeconds} seconds. (`firstMessage`, line 2) | ok |
| 398 | `packages/checks/src/research/text.ts:257` | أنت المسؤول عن شروط الموقع، وملف robots ليس إذنًا. تأكيدك بتاريخ ${m.confirmedOn} ويسري حتى ${m.validUntil}. | You are responsible for the site's terms; a robots file is not permission. Confirmed ${m.confirmedOn}, valid until ${m.validUntil}. (`firstMessage`, line 3) | ok |
| 399 | `packages/checks/src/research/text.ts:259` | ستُحفظ الصور. المجلد: ${m.folder} (يتجاهله git). لا تُودِعه ولا تنشره. | Pictures will be kept. Folder: ${m.folder} (ignored by git). Do not commit or publish it. (`firstMessage`, line 4 when the pictures are kept) | ok |
| 400 | `packages/checks/src/research/text.ts:260` | ستُحذف الصور عند انتهاء الزيارة. المجلد: ${m.folder} (يتجاهله git). لا تُودِعه ولا تنشره. | Pictures are deleted when the visit ends. Folder: ${m.folder} (ignored by git). Do not commit or publish it. (`firstMessage`, line 4 when the pictures are deleted) | ok |
| 401 | `packages/checks/src/research/text.ts:275` | وضع المشروع هو البحث، فلا قواعد ليقيّمها meyar run. لرسم خريطة موقع عام، استعمل: meyar research <address> | This project's mode is research, so meyar run has no rules to run. To map a public site, use: meyar research <address> (`RUN_RESEARCH_INSTEAD`) | ok |
| 402 | `packages/checks/src/research/text.ts:281` | هذا العنوان ليس عامًا، فلم تُرسَل أي طلبات. | This address is not public, so no request was made. (`REFUSAL`, `not_public`) | ok |
| 403 | `packages/checks/src/research/text.ts:285` | لا يوجد إقرار لهذا الموقع. اكتب في طرفيتك: meyar research confirm <العنوان> | There is no confirmation for this site. In your terminal, run: meyar research confirm <address> (`REFUSAL`, `no_confirmation`) | ok |
| 404 | `packages/checks/src/research/text.ts:289` | انتهت مدة الإقرار لهذا الموقع. أعِده في طرفيتك: meyar research confirm <العنوان> | The confirmation for this site has lapsed. Renew it in your terminal: meyar research confirm <address> (`REFUSAL`, `lapsed_confirmation`) | ok |
| 405 | `packages/checks/src/research/text.ts:293` | الإقرار المحفوظ لموقع آخر. | The saved confirmation is for another site. (`REFUSAL`, `confirmation_other_site`) | ok |
| 406 | `packages/checks/src/research/text.ts:297` | القيمة أعلى من الحد الأقصى المسموح، فتُرفض ولا تُخفَّض تلقائيًا. | The value is above the ceiling; it is refused, not lowered for you. (`REFUSAL`, `over_ceiling`) | ok |
| 407 | `packages/checks/src/research/text.ts:301` | لا يعطي الإقرار إلا شخص، في طرفية. | A confirmation can only be given by a person, in a terminal. (`REFUSAL`, `not_a_terminal`) | ok |
| 408 | `packages/checks/src/research/text.ts:305` | لم يُعطِ الموقع ملف robots يمكن قراءته (قد يكون ردّ بفحص ضد البرامج الآلية)، فلم تُفتح أي صفحة. | The site gave no robots file that can be read (it may have answered with a bot check), so no page was opened. (`REFUSAL`, `robots_closes_start`) |  |
| 409 | `packages/checks/src/research/text.ts:309` | رفض الموقع الزيارة. | The site refused the visit. (`REFUSAL`, `site_refused`) | ok |
| 410 | `packages/checks/src/research/text.ts:313` | صفحة البداية حاجز (تسجيل دخول أو تحقق)، فانتهت الزيارة. | The start page is a wall (a login or a check), so the visit ended. (`REFUSAL`, `start_is_wall`) | ok |
| 411 | `packages/checks/src/research/text.ts:317` | لم تُجب صفحة البداية في الوقت المحدد. | The start page did not answer in time. (`REFUSAL`, `start_timeout`) | ok |
| 412 | `packages/checks/src/research/text.ts:335` | انتهت الصفحات التي يمكن الوصول إليها | No more pages could be reached (`ENDED_BECAUSE_LABEL`, `done`) | ok |
| 413 | `packages/checks/src/research/text.ts:336` | بلغت الزيارة حدّ الصفحات | The page budget was reached (`ENDED_BECAUSE_LABEL`, `budget_pages`) | ok |
| 414 | `packages/checks/src/research/text.ts:337` | بلغت الزيارة حدّ الوقت | The time budget was reached (`ENDED_BECAUSE_LABEL`, `budget_time`) | ok |
| 415 | `packages/checks/src/research/text.ts:338` | أوقفها حاجز | A wall stopped it (`ENDED_BECAUSE_LABEL`, `wall`) | ok |
| 416 | `packages/checks/src/research/text.ts:339`<br>`packages/checks/src/research/text.ts:365` | تعذّرت قراءة ملف robots | The robots file could not be read (`ENDED_BECAUSE_LABEL` and `WALL_LABEL`, both `robots_unreadable`) | ok |
| 417 | `packages/checks/src/research/text.ts:340`<br>`packages/checks/src/research/report.ts:650` | لم تُفتح أي صفحة | No page was opened (`ENDED_BECAUSE_LABEL`, `nothing_opened`, and the summary's words when nothing was opened, `researchSummaryLines`) | ok |
| 418 | `packages/checks/src/research/text.ts:341` | قُطعت الزيارة | The visit was interrupted (`ENDED_BECAUSE_LABEL`, `interrupted`) | ok |
| 419 | `packages/checks/src/research/text.ts:342` | رفض الموقع الزيارة | The site refused the visit (`ENDED_BECAUSE_LABEL`, `site_refused`; the same words as row 409 without its full stop) | ok |
| 420 | `packages/checks/src/research/text.ts:358` | تسجيل الدخول | Login (`WALL_LABEL`, `login`) | ok |
| 421 | `packages/checks/src/research/text.ts:359` | رمز تحقق | One-time code (`WALL_LABEL`, `otp`) | ok |
| 422 | `packages/checks/src/research/text.ts:360` | حماية من الروبوتات | Bot protection (`WALL_LABEL`, `bot`) | ok |
| 423 | `packages/checks/src/research/text.ts:361` | صفحة خطأ من النظام | A system error page (`WALL_LABEL`, `system`) | ok |
| 424 | `packages/checks/src/research/text.ts:362` | لم تُجب الصفحة في الوقت المحدد | The page did not answer in time (`WALL_LABEL`, `timeout`) | ok |
| 425 | `packages/checks/src/research/text.ts:363` | رفض الموقع الطلب | The site refused the request (`WALL_LABEL`, `site_refused`) | ok |
| 426 | `packages/checks/src/research/text.ts:364` | عنوان غير عام | A non-public address (`WALL_LABEL`, `private_address`) | ok |
| 427 | `packages/checks/src/research/text.ts:381` | الصفحة الرئيسية | Home (`RESEARCH_KIND_LABEL`, `home`) | ok |
| 428 | `packages/checks/src/research/text.ts:382` | صفحة الفئة | Category (`RESEARCH_KIND_LABEL`, `category`) | ok |
| 429 | `packages/checks/src/research/text.ts:383` | صفحة المنتج | Product (`RESEARCH_KIND_LABEL`, `product`) | ok |
| 430 | `packages/checks/src/research/text.ts:384` | البحث | Search (`RESEARCH_KIND_LABEL`, `search`) | ok |
| 431 | `packages/checks/src/research/text.ts:385` | السلة | Cart (`RESEARCH_KIND_LABEL`, `cart`) | ok |
| 432 | `packages/checks/src/research/text.ts:386` | إتمام الشراء | Checkout (`RESEARCH_KIND_LABEL`, `checkout`) | ok |
| 433 | `packages/checks/src/research/text.ts:387` | صفحة محتوى | Content (`RESEARCH_KIND_LABEL`, `content`) | ok |
| 434 | `packages/checks/src/research/text.ts:388` | نوع غير معروف | Kind unknown (`RESEARCH_KIND_LABEL`, `unknown`) | ok |
| 435 | `packages/checks/src/research/report.ts:71` | نطاق آخر | other domain (`SKIP_WORDS`, `off_site`, the summary's word for links to another domain) | ok |
| 436 | `packages/checks/src/research/report.ts:73` | متغيّر | variant (`SKIP_WORDS`, `variant`) | ok |
| 437 | `packages/checks/src/research/report.ts:82` | الموقع | Site (`UI.site`) | ok |
| 438 | `packages/checks/src/research/report.ts:83` | عنوان البداية | Start address (`UI.address`) | ok |
| 439 | `packages/checks/src/research/report.ts:84` | التاريخ | Date (`UI.date`) | ok |
| 440 | `packages/checks/src/research/report.ts:85` | لماذا انتهت الزيارة | Why it ended (`UI.ended`) | ok |
| 441 | `packages/checks/src/research/report.ts:86` | ما وُصِل إليه بتتبّع الروابط | What was reached by following links (`UI.reached`, the section heading) | ok |
| 442 | `packages/checks/src/research/report.ts:87` | النوع | Kind (`UI.kind`) | ok |
| 443 | `packages/checks/src/research/report.ts:88` | أول صفحة من هذا النوع | First page of the kind (`UI.firstPage`) | ok |
| 444 | `packages/checks/src/research/report.ts:89` | خطوات الروابط | Link steps (`UI.steps`) | ok |
| 445 | `packages/checks/src/research/report.ts:90` | الصفحات التي فُتحت | Pages opened (`UI.pages`, the section heading) | ok |
| 446 | `packages/checks/src/research/report.ts:91` | عنوان الصفحة | Page title (`UI.pageTitle`) | ok |
| 447 | `packages/checks/src/research/report.ts:92` | الخطوات من صفحة البداية | Steps from the start page (`UI.stepsFromStart`) | ok |
| 448 | `packages/checks/src/research/report.ts:93` | روابطها إلى صفحات فُتحت | Links to pages that were opened (`UI.linksTo`) | ok |
| 449 | `packages/checks/src/research/report.ts:94` | روابط لم تُتبَّع، بعددها | Links not followed, by count (`UI.linksOut`) | ok |
| 450 | `packages/checks/src/research/report.ts:95` | حاجز | Wall (`UI.wall`, beside a page's wall) | ok |
| 451 | `packages/checks/src/research/report.ts:96` | التتبّع | Tracking (`UI.tracking`) | ok |
| 452 | `packages/checks/src/research/report.ts:97` | إشعار الموافقة | Consent notice (`UI.consent`) | ok |
| 453 | `packages/checks/src/research/report.ts:99` | أزرار الإشعار كما كتبها الموقع | Notice buttons as the site writes them (`UI.consentButtons`) | ok |
| 454 | `packages/checks/src/research/report.ts:102` | نداءات الموقع الأولى (GET) | The site's own calls (GET) (`UI.ownCalls`) | ok |
| 455 | `packages/checks/src/research/report.ts:104` | طلبات رفضها الزائر من هذه الصفحة | Requests the visit refused from this page (`UI.refusedHere`) | ok |
| 456 | `packages/checks/src/research/report.ts:107` | صورة الصفحة | Page picture (`UI.picture`) | ok |
| 457 | `packages/checks/src/research/report.ts:108` | الحواجز | Walls (`UI.walls`, the section heading) | ok |
| 458 | `packages/checks/src/research/report.ts:109` | الطلبات التي رفضها الزائر، بعددها | Requests the visit refused, by count (`UI.refusals`) | ok |
| 459 | `packages/checks/src/research/report.ts:110` | روابط لم تُتبَّع | Links not followed (`UI.skipped`, the heading) | ok |
| 460 | `packages/checks/src/research/report.ts:111` | المجموع | Total (`UI.total`) | ok |
| 461 | `packages/checks/src/research/report.ts:112` | عبر | via (`UI.via`, before a skipped link's route) | ok |
| 462 | `packages/checks/src/research/report.ts:113` | التتبّع وإشعارات الموافقة | Tracking and consent notices (`UI.trackingSection`) | ok |
| 463 | `packages/checks/src/research/report.ts:115` | أسماء خدمات التتبّع كما تسمّيها الحزمة | Tracking service names, as the pack names them (`UI.trackingNames`) | ok |
| 464 | `packages/checks/src/research/report.ts:118` | صفحات أظهرت إشعار موافقة | Pages that showed a consent notice (`UI.consentSeen`) | ok |
| 465 | `packages/checks/src/research/report.ts:119` | المضيفون | Hosts (`UI.hosts`, the section heading) | ok |
| 466 | `packages/checks/src/research/report.ts:120` | النطاق الذي بقيت فيه الزيارة | The domain the visit stayed in (`UI.scope`) | ok |
| 467 | `packages/checks/src/research/report.ts:121` | نطاق منصة مشتركة | a shared platform domain (`UI.sharedPlatform`) | ok |
| 468 | `packages/checks/src/research/report.ts:122` | المضيف | Host (`UI.hostCol`) | ok |
| 469 | `packages/checks/src/research/report.ts:123` | صفحات فُتحت منها | Pages opened from it (`UI.pagesCol`) | ok |
| 470 | `packages/checks/src/research/report.ts:125` | مضيفون طلبتها الصفحات لطلبات فرعية فقط | Hosts contacted for sub-requests only (`UI.subresource`) | ok |
| 471 | `packages/checks/src/research/report.ts:128` | حدود الزيارة | Visit budgets (`UI.budgets`, the section heading) | ok |
| 472 | `packages/checks/src/research/report.ts:129` | الصفحات | Pages (`UI.budgetPages`) | ok |
| 473 | `packages/checks/src/research/report.ts:130` | الدقائق | Minutes (`UI.budgetMinutes`) | ok |
| 474 | `packages/checks/src/research/report.ts:131` | التوقف بين تحميل الصفحات (بالملي ثانية) | Pause between page loads (ms) (`UI.pause`) | ok |
| 475 | `packages/checks/src/research/report.ts:133` | أقصى وقت لتحميل صفحة واحدة (بالملي ثانية) | One page load cut off after (ms) (`UI.pageTimeout`) | ok |
| 476 | `packages/checks/src/research/report.ts:136` | الحد القصوى المسموح | Allowed ceiling (`UI.ceilings`, before the pages and the minutes) | ok |
| 477 | `packages/checks/src/research/report.ts:137` | المسؤولية | Responsibility (`UI.duty`, the section heading) | ok |
| 478 | `packages/checks/src/research/report.ts:138` | الملف | File (`UI.storiesFile`, before the stories file's name) | ok |
| 479 | `packages/checks/src/research/report.ts:142`<br>`packages/checks/src/research/report.ts:674` | لا شيء | none (`UI.none`, and the summary's word when there are no walls, `researchSummaryLines`) | ok |
| 480 | `packages/checks/src/research/report.ts:239` | العربية | Arabic (the Arabic button of the language switch, `data-set-lang="ar"`) | ok |
| 481 | `packages/checks/src/research/report.ts:601` | ${minutes} د ${seconds % 60} ث | ${minutes}m ${seconds}s (`duration`, the summary's elapsed time, minutes and seconds) | ok |
| 482 | `packages/checks/src/research/report.ts:601` | ${seconds} ث | ${seconds}s (`duration`, the summary's elapsed time under a minute) | ok |
| 483 | `packages/checks/src/research/report.ts:625` | خطوة | step (`stepWord`, one step in the reach line) | ok |
| 484 | `packages/checks/src/research/report.ts:625` | خطوات | steps (`stepWord`, more than one step) | ok |
| 485 | `packages/checks/src/research/report.ts:642` | ولم يُترك أي رابط دون تتبّع | and no link went unfollowed (`researchSummaryLines`, when every link found was followed; it continues the summary's first line) | ok |
| 486 | `packages/checks/src/research/report.ts:645` | ولم تُتبَّع ${notFollowed.total} ${notFollowed.total === 1 ? "رابط" : "روابط"} (${notFollowed.parts.join("، ")}) | ${n} link(s) not followed (the reasons and their counts, joined with the Arabic comma «،») (`researchSummaryLines`; the pair in the middle is رابط for one link and روابط for links) | ok |
| 487 | `packages/checks/src/research/report.ts:653` | فُتحت ${opened} صفحة | ${opened} pages opened (`researchSummaryLines`; when none, the words of row 417) | ok |
| 488 | `packages/checks/src/research/report.ts:657` | زيارة بحثية إلى ${record.host} في ${duration(seconds, lang)}: ${openedText} (الحد ${record.budgets.pages})، ${notFollowedText}. | Research visit to ${host} in ${time}: ${pages opened} (budget ${pages}), ${links not followed}. (`researchSummaryLines`, the summary's first line) | ok |
| 489 | `packages/checks/src/research/report.ts:669` | ما وُصِل إليه بتتبّع الروابط: ${reached}. | Reached by following links: ${reached}. (`researchSummaryLines`, the summary's second line) | ok |
| 490 | `packages/checks/src/research/report.ts:681` | محفوظة | kept (`researchSummaryLines`, the summary's word for the pictures when they are kept) | ok |
| 491 | `packages/checks/src/research/report.ts:684` | محذوفة | deleted (`researchSummaryLines`, the summary's word for the pictures when they are deleted) | ok |
| 492 | `packages/checks/src/research/report.ts:688` | الحواجز: ${walls}. الطلبات المرفوضة التي يمكن أن تغيّر الموقع: ${record.refused_requests.not_get}. الصور: ${pictures}. | Walls: ${walls}. Refused requests that could change the site: ${n}. Pictures: ${kept or deleted}. (`researchSummaryLines`, the summary's third line) | ok |
| 493 | `packages/checks/src/research/report.ts:697` | رُفض لأنه غير عام: ${notPublic} (not_public). رُفض لأنه موقع آخر: ${offScope} (off_scope). | Refused as not public: ${n} (not_public). Refused as another site: ${n} (off_scope). (`researchSummaryLines`, the summary's extra line when requests were refused) | ok |
| 494 | `packages/checks/src/research/report.ts:702` | كل ما سبق مُلاحَظ من صفحات عامة بزيارة آلية. | Every line above was observed from public pages by an automated visit. (`researchSummaryLines`, the summary's last line) | ok |
| 495 | `packages/checks/src/research/text.ts:107` | لا يوجد نموذج مسمّى: لا ملف مشروع فيه طبقة الذكاء الاصطناعي. لم يُرسَل شيء، والزيارة وتقريرها كاملان. | No model is named: there is no project config with the AI layer on. Nothing was sent, and the visit and its report are complete. (`storiesNoModel`, when there is no project config) | ok |
| 496 | `packages/checks/src/research/text.ts:111` | لا يوجد نموذج مسمّى: طبقة الذكاء الاصطناعي موقفة في ${configFile}. لم يُرسَل شيء، والزيارة وتقريرها كاملان. لتشغيلها: ai.enabled: true واسم نموذج في الملف. | No model is named: the AI layer is off in ${configFile}. Nothing was sent, and the visit and its report are complete. To turn it on: ai.enabled: true and a model named in the file. (`storiesNoModel`, when a config file exists) | ok |
| 497 | `packages/checks/src/research/text.ts:119` | المتغير ${env} الذي يسمّيه key_env غير موجود أو فارغ. لم يُرسَل شيء، والزيارة وتقريرها كاملان. | The variable ${env} named by key_env is not set or is empty. Nothing was sent, and the visit and its report are complete. (`storiesNoKey`) | ok |
| 498 | `packages/checks/src/research/text.ts:126` | تحتاج القصص إلى زيارة حفظت صورًا؛ هذه الزيارة لم تحفظ أي صورة، فلم يُرسَل شيء. | Stories need a visit that saved pictures; this visit saved none, so nothing was sent. (`STORIES_NEED_PICTURES`) | ok |
| 499 | `packages/checks/src/research/text.ts:133` | النموذج ${model} على ${host}: تُرسَل ${pictures} صورة من هذه الزيارة، صورًا فقط بلا نصّ الصفحات. | Model ${model} at ${host}: sending ${pictures} pictures of this visit, pictures only, no page text. (`storiesSendingLine`) | ok |
| 500 | `packages/checks/src/research/text.ts:140` | لم يصل جواب يمكن استخدامه من النموذج، فلم يُكتب ملف قصص، ولم يتغير شيء آخر. | No answer of the model could be used, so no stories file was written and nothing else changed. (`STORIES_NONE_USABLE`) | ok |
| 501 | `packages/checks/src/research/text.ts:146` | لم تُكتب القصص؛ لم يُرسَل شيء آخر ولم يتغير شيء في الزيارة. | The stories were not made; nothing else was sent and nothing of the visit changed. (`STORIES_NOT_MADE`) | ok |
| 502 | `packages/checks/src/research/text.ts:153` | كُتبت القصص في ${file}: ${items} بند. رأي نموذج، وليس نتيجة. | Stories written to ${file}: ${items} items. A model's opinion, not a result. (`storiesWrittenLine`) | ok |
| 503 | `packages/checks/src/research/text.ts:160` | على مسار الوكيل يقرأ الوكيل الصور بعد الزيارة، فلا تعمل القصص إلا مع --keep-pictures. لم يُرسَل شيء، وتُحذف الصور كالعادة. | On the agent route the agent reads the pictures after the visit, so stories work only with --keep-pictures. Nothing was sent, and the pictures are deleted as always. (`STORIES_AGENT_NEEDS_KEPT`) | ok |
| 504 | `packages/checks/src/research/text.ts:167` | لم يُرسَل شيء من معيار. يسرد ${file} الصور التي يجب أن يقرأها وكيلك، وما يكتبه الوكيل يبقى على حكمك أنت. | Meyar sent nothing. ${file} lists the pictures your agent must read; what the agent writes is yours to judge. (`storiesWorklistLine`) | ok |
| 505 | `packages/checks/src/research/text.ts:174` | مسار وكيل: لم يُرسل معيار شيئًا، ولا يمكنه التحقق مما قرأه الوكيل ولا أيّ نموذج قرأه. | An agent route: Meyar sent nothing and cannot check what the agent read or which model read it. (`AGENT_ROUTE_NOTE`, in the report in place of a stories section on the agent route) | ok |
| 506 | `packages/checks/src/research/report.ts:139` | النموذج | Model (`UI.model`, in the report's stories section) | ok |
| 507 | `packages/checks/src/research/report.ts:140` | بصمة التعليمات (sha256) | Instructions hash (sha256) (`UI.instructions`, in the report's stories section) | ok |
| 508 | `packages/checks/src/research/report.ts:141` | الصور التي أُرسِلت | Pictures sent (`UI.picturesSent`, in the report's stories section) | ok |
| 509 | `packages/checks/src/research/text.ts:186` | طبقة الذكاء الاصطناعي كانت سترسل صور هذه الزيارة إلى النموذج المسمّى في meyar.config.yaml. لا تبدأ الطبقة إلا بأمر المطوّر نفسه، لا بنداء أداة: شغّلها في طرفيتك: meyar research <address> --stories. لم تُفتح أي صفحة ولم يُرسَل شيء. | The AI layer would send this visit's pictures to the model named in meyar.config.yaml. The layer starts only from the developer's own command, never from a tool call: run it in your terminal: meyar research <address> --stories. No page was opened and nothing was sent. (`STORIES_NEED_TERMINAL`) | ok |
| 510 | `packages/checks/src/research/text.ts:192` | على مسار الوكيل يسرد ملف القصص الصور ليقرأها الوكيل بعد الزيارة، فتحتاج stories أيضًا إلى keep_pictures: true. لم تُفتح أي صفحة ولم يُرسَل شيء. | With interface: agent the worklist lists the pictures for an agent to read after the visit, so stories also need keep_pictures: true. No page was opened and nothing was sent. (`STORIES_TOOL_NEEDS_KEPT`) | ok |
| 511 | `packages/checks/src/report/text.ts` (`NOTHING_CHECKED_TEXT.sentence`, beside a journey in the report's steps section) | لم يُفحص شيء في هذه الرحلة. | Nothing was checked in this journey. (`NOTHING_CHECKED_TEXT.sentence`) |  |
| 512 | `packages/checks/src/report/text.ts` (`NOTHING_CHECKED_TEXT.place`, on an `open_item` step's line) | المكان ${place} من ${list} | place ${place} of ${list} (`NOTHING_CHECKED_TEXT.place`) |  |
| 513 | `packages/checks/src/report/text.ts` (`NOTHING_CHECKED_TEXT.page`, on a step's line as "page: <name>") | الصفحة | page (`NOTHING_CHECKED_TEXT.page`) |  |
| 514 | `packages/checks/src/report/text.ts` (`CHAIN_VERDICT_TEXT.chain_missing_product`, the verdict's sentence on a failed link of a chain, in the report and JUnit) | أُرسل الحدث بعد الحدث الأول دون المنتج الذي تتبعه السلسلة | the event was sent after the first one without the product the chain follows |  |
| 515 | `packages/checks/src/report/text.ts` (`CHAIN_VERDICT_TEXT.chain_missing`, the verdict's sentence on a failed link of a chain) | المعلومة غائبة من هذا الحدث | the detail is missing from this event |  |
| 516 | `packages/checks/src/report/text.ts` (`CHAIN_VERDICT_TEXT.chain_changed`, the verdict's sentence on a failed link of a chain) | المعلومة في هذا الحدث تختلف عن معلومة الحدث الأول | the detail differs from the first event's |  |
| 517 | `packages/checks/src/report/text.ts` (`CHAIN_TEXT.title`, the heading of the chains in the report) | سلاسل التتبع | Tracking chains |  |
| 518 | `packages/checks/src/report/text.ts` (`CHAIN_TEXT.reachOrder`, on a link whose event is the order's) | لا يصل التشغيل إلى صفحة الطلب أبدًا، فلا يُفحص هذا الحدث | A run never reaches the order page, so this event is not checked by a run |  |
| 519 | `packages/checks/src/report/text.ts` (`CHAIN_WORD.pass`, the status of a link in a chain's line) | نجح | pass |  |
| 520 | `packages/checks/src/report/text.ts` (`CHAIN_WORD.fail`, the status of a link in a chain's line) | فشل | fail |  |
| 521 | `packages/checks/src/report/text.ts` (`CHAIN_WORD.could_not_test`, the status of a link in a chain's line) | تعذّر الاختبار | could not test |  |
| 522 | `packages/checks/src/report/text.ts` (`CHAIN_WORD.not_applicable`, the status of a link in a chain's line) | لا ينطبق | not applicable |  |
| 523 | `packages/checks/src/report/text.ts` (`CHAIN_WORD.map_stale`, the status of a link in a chain's line) | الخريطة قديمة | map stale |  |
