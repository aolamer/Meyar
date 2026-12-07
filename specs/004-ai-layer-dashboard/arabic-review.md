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

## F. Read in place

- **`CONTRIBUTING.ar.md`, lines 106 to 156**, the section «طبقة الذكاء الاصطناعي الاختيارية» (five rules for a contributor), and
  the new sentences in rule 4 about the visual switches of the demo app. It is long prose; read it in the file and send
  corrections as `line: new wording`.
- **`docs/ai.md`** is English only. The only Arabic word in it is the accepted answer «نعم». If you want an Arabic version of
  it, say so: it is a new document, not a review.

