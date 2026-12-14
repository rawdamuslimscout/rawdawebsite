# The hobby-badge catalogue (increment 8)

The Arab Scout Region's (الإقليم الكشفي العربي) four hobby-badge guides, 2020 editions,
sent by the user on 2026-12-11, turned into data for the registry. Design:
[../08-badges-progression.md](../08-badges-progression.md). Questions for the troop:
[../questions-badges-ar.md](../questions-badges-ar.md).

**Licence.** Each guide's colophon: «© حقوق الملكية الفكرية للاقليم الكشفي العربي. يجوز
للجمعيات الكشفية العربية إعادة طباعة هذا الدليل واستخدامه.» The texts and pictures are the
Region's, used as it allows.

## Files

| File | What |
|---|---|
| `catalogue.json` | The four guides: groups, badges (key, name, page, picture, the sentence of the rule, `passCount`, requirements with their sub-points and the compulsory flag), the scouts' medals, prerequisites, and the checks below. Increment 8a's migration seeds from it |
| `cubs-ar.md`, `scouts-ar.md`, `advanced-ar.md`, `rovers-ar.md` | One review page per guide, in Arabic, for the troop |
| `pictures/<guide>/<slug>.webp` | Each badge's picture, 256 px, transparent background; `medal-<group>.webp` for the scouts' medals. The application serves the same files from `public/images/badges/` |

Increment 8a's migration (`20261214120000_badge_catalogue`) was written from
`catalogue.json` by `scripts/badge-catalogue-sql.mjs`; `tests/badge-catalogue.test.ts`
checks that the migration still holds that script's output and that every picture is
served. A later correction of the catalogue is made in «دليل الشارات», not here: these files
stay as the guides were received.

A badge's key is `<guide>.<slug>`: the same slug for the same name in every guide
(`cubs.cyclist`, `scouts.cyclist`, `advanced.cyclist`), but each is its own badge, since the
requirements differ.

## How it was made

1. The text layer of each PDF was read with PyMuPDF. The fonts map the lam-alef ligature to
   its two letters in reverse order (`خاللها` for `خلالها`); the ligature's alef has zero
   width, which identifies it, and the pair was swapped back. Tatweel (ـ) was removed.
2. Numbers, brackets and punctuation still came out in visual order, and some lines with
   their words reversed. Each badge page was rendered and the text checked against the
   image, page by page, keeping the guide's own spelling and typos.
3. The pictures are the images embedded in the PDFs, with their transparency. The cubs'
   pictures, which had none, had their white margin made transparent. Each was cropped and
   reduced to 256 px WebP.
4. A script checks that every badge page was transcribed, that the numbering runs 1, 2, 3…,
   that a pass count isn't larger than the number of requirements, that each compulsory
   number exists, and compares each group's index page with its badge pages.

The text is **as printed**: «هاوى» and «هاوي», «الكهربائى» and «الكهربائي» stay as each page
prints them. Digits are Western (the PDFs' text), shown as the font draws them.

## Counts

| Guide | Badges | Requirements | Groups | Medals | Rule |
|---|---|---|---|---|---|
| Cubs | 74 | 399 | 10 | — | 56 badges «N of M», 4 of them with compulsory requirements; 18 «all» |
| Scouts | 87 | 570 | 10 | 10 | 48 «N of M», 33 with compulsory requirements; 39 «all» |
| Advanced | 90 | 662 | 10 | — | all 90 «all» |
| Rovers | 20 | 147 | — | — | all 20 «all» |

## Discrepancies in the guides

### They change a rule (question 13 asks the troop)

1. **Scouts, «السباح»**: the rules (p. 6) give it as the example of a compulsory requirement:
   5 of 6 including no. 3, with a 10 m swim in two styles. Its own page (p. 15) says pass
   all six, with a 100 m swim. The catalogue follows p. 15.
2. **Cubs, «قارئ القرآن»** (p. 36): the guide numbers 1–8 and asks for 5, but its «3» and «4»
   are the list of tajweed rules under no. 2. Read as 6 requirements (5 to pass), with the
   tajweed rules as no. 2's sub-points.
3. **Cubs, «صديق الطبيعة»** (p. 24): the guide numbers 1–6 (pass all), but «2»–«4» are the
   rest of no. 1's sentence. Read as 3 requirements.
4. **Cubs, «الملاح»** (p. 79) requires «شارة قائد شراع», which the cubs guide doesn't have.
5. **Numbering that skips or repeats** (all of them «pass all», so the count doesn't
   change, only the numbers; the catalogue numbers them in order and keeps the printed
   number):
   - advanced «راكب الدراجة» (p. 10): 1–7 then 9;
   - advanced «الدليل» (p. 57): 1, 2, 3, 4, 1;
   - rovers «الإعلامي» (p. 8): 2 twice;
   - rovers «الملاح البري» (p. 10): 8 twice;
   - rovers «المترجم» (p. 20): the first is unnumbered.
6. **Cubs, «المخيم»** (p. 51): an unnumbered, unfinished line «شارك في مخيم صيفي» runs into
   no. 5; kept inside it.
7. **Prerequisites** are written as requirements «يحصل على شارة …» (17 of them): الغواص needs
   السباح, and المنقذ in the scouts and advanced guides; قائد شراع needs المجدف; the
   navigators (ملاح نهري، ملاح بحري، cubs الملاح) need المجدف and قائد شراع. In the catalogue
   each such requirement names the badge (`requiresBadge`), so the system can tick it when
   the badge is earned.

### Index pages and badge pages disagree

The index page of each group (and the guide's general list) doesn't always match the badge
pages. The catalogue follows the badge pages. `catalogue.json` → `indexDifferences` has
every case (41, of which 13 are only spelling); the ones that matter:
- **Scouts**: the index of «الخدمة العامة» (p. 64) lists «هاوي الأعمال المنزلية» (a cubs
  badge) and not «صديق المجتمع», which has a page (p. 67). «مخاطب الإشارة» is listed
  (p. 52) without a page. The general list names «الطيار الشراعي» and «القافز بالمظلات»
  under الفنون الجوية; only the advanced guide has them. The index of الفنون الجميلة says
  «المصمم», the page «مصمم الجرافيك» (p. 111).
- **Cubs**: «هاوي الثقافة العامة» is listed (p. 32) without a page; «مكافح الفيروسات»
  (p. 64) and «صانع العرائس» (p. 95) have pages but aren't listed.
- **Advanced**: the culture index (p. 29) lists «هاوي الثقافة العالمية» (the page is «هاوي
  الصداقة العالمية», p. 43) and omits «المرنم» (p. 34) and «هاوي الثقافة المقدسية» (p. 44);
  the marine index (p. 76) lists «هاوي الثقافة الرقمية», a science badge; the fine-arts
  index (p. 92) lists «الخطاط», which has no page; «هاوي الثقافة الجوية» (p. 88) isn't in
  its index.
- **Rovers**: the list (p. 7) says 16 badges and names 19; it has «الملاح البحري» and «الخدمة
  العامة» where the pages are «الملاح البري» (p. 10) and «تنمية المجتمع» (p. 13), and omits
  «المسعف» (p. 27). The guide has 20 badge pages.

### A requirement that seems to belong elsewhere (kept where printed)

- «مكافح الآفات» (scouts p. 33 no. 5, advanced p. 28 no. 5): a report on the area's birds.
- Cubs «الراصد الجوي» (p. 82) no. 3 and advanced «الراصد الجوي» (p. 87) nos. 3 and 6:
  aircraft types, tails and wings.
- Advanced «قائد زورق آلي» (p. 83) no. 4: leading sailing boats.
- Advanced «لاعب الفريق» (p. 15) no. 5: an individual sport.
- Rovers «المدرب» (p. 26) no. 1 is word for word «العمل التطوعي» (p. 16) no. 1.
- Scouts «هاوي مهن بحرية» (p. 92) no. 7 is cut off at the bottom of the page.

### Pictures

- Advanced: three pairs of badges share one picture: «المقتنى» and «مقتفى الأثر» (pp. 39,
  53), «الرحالة» and «المغامر» (pp. 46, 52), «المسعف» and «صديق بنك الدم» (pp. 61, 63).
- Advanced «المرنم» (p. 34): a plain shape, not the pentagon of the others.
- Rovers: four pictures are small in the PDF (158×179 px: pp. 10, 12, 19, 20) and look soft
  when enlarged.

### Other

- «هاوي الثقافة المقدسية» (scouts p. 49, advanced p. 44): «هذه الشارة إلزامية للارتقاء من
  مرتبة الثاني إلى الأول» (question 14).
- The scouts guide's colophon (p. 129) is titled «دليل شارات الهوايات لمرحلة الأشبال».
- Headings and intros often spell the same name differently («هاوى» / «هاوي», «الكهربائى» /
  «الكهربائي», «قائد شراع» / «قائد الشراع»); the catalogue uses the heading.
- Typos are kept as printed: words run together («يجتازما», «علىشارة»), «الموطنين», «عمق بشر»,
  «قوعد», «يستخدام», and so on.
