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

The build and evaluation read the model assets under semantic/model or download them from Hugging Face and verify SHA-256. The 20 development checks include safety rules and date handling. Two batches of 10 questions are reported separately. The first scored 8/10 before example improvements. The second scored 9/10 before correcting confusion between receipts and enrollment intake. Both are now regression examples. Run npm start to serve the local HTML on http://127.0.0.1:3251.

## Admin Agent

Open dist/Odeon-Admin.html or visit /agent on the same local server. Try “Move Sarah to Friday at 4”, then “4:45”, then the four reporting questions above. Switching to a report withdraws the pending move. To change the fictional calendar, request the move again and hold the confirmation button. A typed confirmation cannot apply it. Reload to check the saved lesson. Browser storage holds the fictional schedule and conversation history. Report fixtures are a separate fixed snapshot.

The dashboard route /dashboard/agent and shortcut require development mode and NEXT_PUBLIC_ODEON_AGENT=1. The dashboard uses local rule-based interpretation. Both standalone HTML files include MiniLM for report selection. Scheduling uses the local move rules in every mode. This pilot supports one-time piano moves from January 12 through 15. Short-notice requests remain pending locally.

## Optional direct OpenAI trial

With OPENAI_API_KEY in the server environment, run `npm start -- --openai`. Both / and /agent share the loopback report endpoint and a limit of 20 model calls per process. Each call uses the OpenAI account's API billing. The limit controls call count only. The offline files never use this key.

Only use fictional prompts. GPT-4.1 mini receives the report question, previous tool and period. It selects a report and date preset through a strict schema. The server validates the selection and calculates the answer from fixtures. The adapter has been tested with simulated responses. A live provider check and authenticated school integration remain pending.
