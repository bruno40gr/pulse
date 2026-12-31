# Reporting Ask · fictional school

Open dist/Odeon-Ask.html in a recent desktop browser and click Ask. The file includes the MiniLM sentence model, its runtime, the existing drawer, and fictional data. The school date is January 12, 2027 in Los Angeles. No setup or sign-in is needed for the HTML file.

Try these in order.

1. How much did we collect last month?
2. How did enrollment changes affect that?
3. Break it down by payment method.
4. What about this month?

December receipts are $110 against $100 in November. The new enrollment adds $180 per month and accounts for $90 in December receipts. The withdrawn enrollment accounts for $100 in November. Another $20 came from retail. One subscription has incomplete billing history. Closing the drawer resets the conversation.

## Scope

The offline model ranks example questions by semantic similarity. A low score or narrow margin requests clarification. The model selects a report. Odeon produces the numbers and wording. The previous successful report and period carry forward. This demo does not support unrestricted chat, school lookups, or writes. The data and handlers are bundled separately from the live route. Use only fictional questions.

## Rebuild from the repository

Install the application dependencies at the repository root. In scripts/reporting-ask with Node 22 or newer, run:

```sh
npm ci
npm run build
npm test
npm run evaluate
```

The build and evaluation read the model assets under semantic/model or download them from Hugging Face and verify SHA-256. The 20 development checks include safety rules and date handling. The 10 held-out phrasings are reported separately. Run npm start to serve the local HTML on http://127.0.0.1:3251.

## Optional hosted trial

With a verified Vercel AI Gateway account and AI_GATEWAY_API_KEY in the server environment, run `npm start -- --gateway` and visit the loopback URL. The hosted mode sends each question, the prior tool and period to GPT-4.1 mini. Never enter school data. The model can select a report and date preset. The server validates the selection and runs the fictional calculators. Hosted calls use team credits. A process accepts up to 20 model calls. This count is not a spending cap. No credentials are bundled. The live hosted call needs account verification. Its adapter has been tested with simulated responses only.
