# تماريني

تطبيق ويب للآيفون يعرض جدول التمارين مع مجسم ثلاثي الأبعاد، ويسجل الأوزان والتكرارات وقياسات InBody على الجوال.

- الجدول في `src/plan.ts`. بعد تغييره شغّل `npm run data` لتنزيل الحركات الجديدة، ثم `node --experimental-strip-types scripts/images.mjs` لرسم صورها (يحتاج Playwright).
- بدائل التمرين المشغول في `SWAPS` داخل نفس الملف، وليست من الجدول: تُختار ليوم واحد.
- مؤقت الراحة في `src/rest.ts`، وحساب الوزن المقترح (`advise`) وتقرير الشهر (`report`) في `src/store.ts`.
- `npm install` ثم `npm test` ثم `npm run build`. الناتج في `dist/`، ملفات ثابتة تعمل من أي مسار على HTTPS.
- النشر على Vercel من فرع `main`، وإعداداته في `vercel.json`.
- السجل في localStorage على الجهاز، ولا يُرسل لأي مكان.
- ورقة InBody تُقرأ داخل المتصفح: النص من ملف PDF بمكتبة PDF.js، والصور بمحرك Tesseract (ملفاتهما في `ocr/`)، والأرقام تُستخرج في `src/inbody.ts` (ورقة InBody، أو إيصال الموازين الطويل)، وأرقام كل جزء من الجسم في `src/segments.ts`، ورسمتها في `src/figure.ts`. شكل الجسم في `src/shape.ts`: المجسم نفسه، وسماكة كل جزء محسوبة من عضله ودهونه، وأحكام «طبيعي» و«أقل» و«أعلى» في `src/build.ts`. الورقة لا تُرسل ولا تُحفظ.
- `src/player` من [talktofit-3d-exercises](https://github.com/cihataykas/talktofit-3d-exercises)، مع تغيير الإضاءة وشدة تلوين العضلات في `index.ts`. الرخص في `licenses/`.
