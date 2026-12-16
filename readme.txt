=== AlphaRecall – AI Chatbot for Customer Support & WooCommerce ===
Contributors: alphastudio
Tags: chatbot, ai assistant, live chat, woocommerce, customer support
Requires at least: 6.5
Tested up to: 7.2
Requires PHP: 8.1
Stable tag: 0.8.11
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Turn visitors into customers. An AI assistant that reads your site, answers questions, books appointments and recommends products, day and night.

== Description ==

**It handles the questions. You get the results.**

AlphaRecall puts an AI assistant on your WordPress site. It learns from the pages, posts, products and documents you choose, answers visitors in the language they write in, and turns conversations into bookings, requests and customers. You follow everything from a dashboard inside wp-admin.

= Why AlphaRecall =

* **It answers from your site, not from the internet.** Prices, hours, services and policies come from your own content. When the answer is not there, the assistant says so and offers to put the visitor in touch with you, instead of guessing.
* **It gets things done.** Booking, contact, quote and callback forms open in the chat, filled in from the conversation. Nothing is sent until the visitor confirms.
* **It knows your store and your calendar.** With WooCommerce it shows products, checks an order's status and coupon codes, and builds a cart link. With Google Calendar it offers only free slots and writes the booking to your calendar.
* **Your team stays in charge.** Take over any chat from wp-admin: the assistant steps aside while you reply. Questions it could not answer are collected, so you can teach it the missing answer.
* **It is light on your pages.** A page loads only the chat button (17 KB, deferred); the chat starts when a visitor reaches for it. On our test page, Lighthouse mobile went from 53 to 94.
* **Privacy first.** Nothing is sent until an administrator connects the site and agrees. The widget asks for consent before keeping contact details, and you set how long conversations are kept.

= How it works =

1. **Install and connect.** Activate the plugin, open AlphaRecall in the admin menu and connect your site with your company details (Italian businesses only for now). Your account starts with a 15-day free trial.
2. **Choose what it learns from.** Pick the pages, posts, products, FAQs and documents. The assistant keeps up when they change.
3. **Make it yours.** Name the assistant, pick its colors, avatar, welcome message and suggested questions and preview it live.

= Answers your visitors can use =

Besides text, the assistant answers with cards: products with their price, booking and contact forms, quote requests, tables, charts and maps. Maps are drawn from a self-hosted OpenStreetMap archive (Protomaps format) on the AlphaRecall map server; no Google Maps tiles are loaded.

= Your dashboard in wp-admin =

* **Today**: what happened, the requests waiting for an answer and how the assistant is doing.
* **Messages**: every conversation; take over a chat and reply yourself.
* **Requests**: contact, quote, callback and appointment requests, with their status.
* **Statistics**: conversations, answered questions, handoffs and the questions still without an answer.
* **Training**: choose the content, add documents and FAQs, and try the assistant: **Try** shows, beside each answer, the pages and FAQs it was written from. With FAQs (Performance plan and up), an unanswered question becomes a new FAQ in one click.
* **Customization**: the widget's colors, position, avatar, welcome message and suggested questions, with a live preview.
* **Integrations and channels**: WooCommerce, Google Calendar and the services still to come.
* **Settings**: team access, notifications, privacy and your plan.

The widget loads its own fonts locally and follows the visitor's light or dark preference. WooCommerce and Google Calendar stay off until you turn them on, and WooCommerce only runs while WooCommerce is active.

= An AlphaRecall account is required =

The assistant runs on the AlphaRecall cloud service; an administrator connects the site from the AlphaRecall menu, and nothing is sent before that. For now it is for businesses in Italy: connecting asks for an Italian VAT number (partita IVA) and an Italian billing address. The 15-day free trial includes a limited number of replies; when it ends or they are used up, the service stops answering and the widget is hidden until you choose a paid plan, which adds replies and features. Plans and pricing: [alpharecall.com](https://alpharecall.com/).

= What each plan includes =

The AlphaRecall service applies the plan. The plugin's own settings (colors, avatar, texts and the credit link) are the same on every plan.

* **Trial**: answers from your content, with tables and charts.
* **Base**: contact, callback and booking forms, product cards, your address on a map, newsletter sign-ups, WooCommerce product answers, and suggested follow-up questions under each answer.
* **Performance**: quote requests, WooCommerce order status, coupon checks and cart links, and FAQs, including the one-click FAQ from an unanswered question.
* **Business**: the support team role, for people who are not administrators, and team alerts on Telegram and Slack (coming soon).

== External services ==

AlphaRecall is a hosted service: the assistant, the conversations and the dashboard data live on the AlphaRecall API, and the plugin is its WordPress client. Every service the plugin, the dashboard or the widget can contact is listed here, with what is sent and when.

None is contacted before a site administrator ticks "I agree" and clicks **Connect** on the connection screen: until then no request leaves the site and the widget is not shown. Your site's PHP only ever calls the AlphaRecall API, and the plugin loads no third-party script.

= AlphaRecall API (api.alpharecall.com) =

Runs the assistant, stores conversations and requests, powers the dashboard. Operated by AlphaRecall.

* When you connect: the site address, to create your account. AlphaRecall then calls a public endpoint of your site (`/wp-json/alpharecall/v1/enroll/verify`) once, to confirm the request comes from it. Once connected, the site name too, to label your dashboard and reports. The connection screen also sends the company name, VAT number and billing address you enter and, as proof that the Terms were accepted, the name, e-mail address and IP address of the administrator who accepted them, with the date, time and Terms version. Before the first paid plan's payment, the e-mail address the administrator confirms with a code sent to it, with the same proof.
* While training: the pages, posts, products and documents you select, and again when they change.
* When a visitor chats: the messages, the files they attach, the contact details they choose to leave, their IP address (rate limiting and abuse protection) and the page they are on, to generate the answer and store the conversation. The service has the messages processed by the AI and search providers below, some based in the United States; none of them trains on them.
* WooCommerce (off until you turn it on under Integrations and channels): products and order events (number, status, totals, product IDs, dates; no customer details). For an order question the service sends your site the order number and the e-mail the visitor gave, and gets the order (number, status, date, items with name, quantity, price and image, totals) only if that e-mail is its billing e-mail. A coupon check sends the code and gets its validity, discount, expiry and usage limits; a cart link request gets the product name and an add-to-cart link.
* Logged-in WordPress users (off by default): with "Recognize WordPress users" on in Settings > Privacy, the widget registers a logged-in user as a visitor when the chat loads, sending their display name, e-mail address, WordPress user ID and avatar URL.
* In the dashboard: the settings you change and the requests you handle. Each request carries the WordPress user ID, e-mail address and role of the administrator or support team member making it, so the service applies their permissions and records who did what. A team member's name is sent and shown to the visitor with their reply.

Terms: https://alpharecall.com/terms-and-conditions/
Privacy: https://alpharecall.com/privacy-policy/

= AI and search providers of the AlphaRecall API =

Your site never calls these: the AlphaRecall API sends each one what its step needs, with training denied and Zero Data Retention wherever offered.

* OpenRouter routes every model request below. Terms: https://openrouter.ai/terms Privacy: https://openrouter.ai/privacy
* Anthropic (Claude) writes the answers and the dashboard's drafts from the messages and the passages of your content they need; it may keep them up to 30 days, never for training. Terms: https://www.anthropic.com/legal/commercial-terms Privacy: https://www.anthropic.com/legal/privacy
* OpenAI's GPT model answers only the retry after a provider error, with zero retention. Terms: https://openai.com/policies/services-agreement/ Privacy: https://openai.com/policies/privacy-policy/
* DeepInfra runs Meta's Llama Guard, the safety check of each visitor message (when it fails, OpenAI's open gpt-oss-safeguard model on a zero-retention host), with zero retention. Terms: https://deepinfra.com/terms Privacy: https://deepinfra.com/privacy
* Nebius (EU) turns your content and each visitor question into search vectors; each question also goes to Prime Intellect (the first answer wins), with zero retention. Terms: https://docs.nebius.com/legal/terms-of-use/ https://www.primeintellect.ai/terms-of-service Privacy: https://docs.nebius.com/legal/privacy/ https://www.primeintellect.ai/privacy-policy

= AlphaRecall map tiles (api.alpharecall.com/maps) =

When the assistant shows a location on a map, the visitor's browser loads the tiles from the AlphaRecall map server, which receives the visitor's IP address and the map area shown. Same Terms and Privacy Policy as above. Map data © OpenStreetMap contributors.

= Polar (polar.sh), payments =

A plan upgrade sends you to a checkout page hosted by Polar, our payment provider. The plugin handles no card data.
Terms: https://polar.sh/legal/terms
Privacy: https://polar.sh/legal/privacy

= Telegram and Slack (optional team alerts, Business plan) =

Not switched on yet: shown as coming soon, nothing is sent. Then: off until an administrator connects one under Integrations and channels; the AlphaRecall service, not your site, sends the alerts.

* Telegram: the plugin links to our bot (`t.me`) with a single-use code valid 15 minutes; after Start the service stores that chat's ID, name and type and reads nothing else there. Disconnecting or /stop removes it.
* Slack: our Slack app (Slack's consent page; the service stores, encrypted, the token, the workspace's ID and name and the one channel you choose, and writes only there; disconnecting revokes the token) or an incoming webhook you paste (`https://hooks.slack.com/services/...`, stored encrypted).
* Each alert (handoff and its reminder, contact request, booking, new lead, customer e-mail reply, reply target close or missed): your site's address, the kind of event, the visitor's request (shortened), the booking time and a dashboard link; the visitor's name, e-mail and phone only if you turn that on.

Terms: https://telegram.org/tos https://slack.com/terms-of-service/user
Privacy: https://telegram.org/privacy https://slack.com/trust/privacy/privacy-policy

= Calendly, Zendesk and Zapier =

Not switched on yet: shown as coming soon, nothing is sent. Then: only once an administrator connects one under Integrations and channels. The AlphaRecall service, not your site, calls them and keeps the access token encrypted.

* Calendly: reads free times; a booking sends its time, the visitor's name, e-mail and request.
* Zendesk: a handoff opens a ticket with the request, name, e-mail and phone.
* Zapier: a new lead, booking, contact request, handoff or customer reply is sent to the Zaps you switch on.

Terms: https://calendly.com/terms https://www.zendesk.com/company/agreements-and-terms/ https://zapier.com/legal
Privacy: https://calendly.com/privacy https://www.zendesk.com/company/agreements-and-terms/privacy-notice/ https://zapier.com/privacy

= Gravatar (avatars) =

The plugin takes avatars with `get_avatar_url()` (Gravatar, by Automattic, unless your site uses local avatars) for the people who answer chats and, with "Recognize WordPress users" on, for logged-in visitors. The address (it holds a hash of the e-mail) goes to the AlphaRecall API with the profile; the browser that shows the picture loads it from Gravatar, which sees its IP address.
Terms: https://automattic.com/tos/
Privacy: https://automattic.com/privacy/

= Google Maps (links only) =

Nothing is loaded from Google Maps. A location card's "Directions" link and the business details card link to your map address (or a Google Maps search for your business address); Google is reached only when a visitor clicks one, with your address or coordinates.
Terms: https://policies.google.com/terms
Privacy: https://policies.google.com/privacy

= Your own map tile server (optional, developers) =

The `ALPHARECALL_MAP_OSM_SELFHOST_URL` constant points the widget's maps at a tile server you choose and operate; the visitor's browser then loads the tiles from it. Not set by default.

= Google Calendar (optional) =

Off until you connect it under Integrations and channels. You sign in on Google's own page; your site never calls Google. The AlphaRecall service then reads your free and busy times and your calendar list, and creates, moves and cancels the events of the appointments visitors book (with the name and contact details the visitor gave). Disconnecting stops it.
Terms: https://policies.google.com/terms
Privacy: https://policies.google.com/privacy

= Your own webhook address (optional) =

Under Settings > Advanced you can enter an address of your own. When a conversation is handed to your team, the service sends it the request (the details the visitor left and a reference to the conversation). You choose and operate the receiver. Not set by default.

= Addresses in the code that are never contacted =

These addresses are in the plugin's files, but the plugin never requests them:

* Map licence notice: maps show "© OpenStreetMap" and "Protomaps" linked to openstreetmap.org and protomaps.com, the attribution the map data licence (ODbL) requires. Nothing is requested until someone clicks.
* Examples in form fields: youtube.com, x.com, tiktok.com, linkedin.com, instagram.com, facebook.com, maps.google.com, example.com, esempio.com, tuosito.it and yoursite.com are placeholders where you type your own addresses.
* Bundled open source libraries: react.dev, github.com, radix-ui.com, leafletjs.com, fb.me and docs.expo.dev occur in the libraries' error messages and comments; w3.org, json-schema.org and ibm.com are XML and JSON schema identifiers.

== Source code ==

The files in `assets/js/` and `assets/css/` are compiled and minified, except `assets/js/connect.js`, `assets/js/report.js` and `assets/css/report.css`, written by hand. The complete human-readable source (React and TypeScript) of the compiled files is in this plugin, in `chat-ui/`:

* `assets/js/chat.js` (the chat launcher, the only widget script a page loads): `chat-ui/src/launcher/`.
* `assets/js/chat-app.js` and `assets/css/chat.css` (the widget, loaded by the launcher when a visitor reaches for the chat): `chat-ui/src/main.tsx` and the files it imports.
* `assets/js/chat-card-chart.js` and `assets/js/chat-card-map.js` (the chart and map cards, loaded from the plugin's own folder the first time an answer shows one): `chat-ui/src/components/tool-ui/chart/bundle.ts` and `chat-ui/src/components/tool-ui/geo-map/bundle.ts`, built by `chat-ui/build-tools/card-bundles.ts`.
* `assets/js/chat-maps.js` (the map shown in the chat): `chat-ui/src/maps-runtime/`.
* `assets/js/admin.js`, every file in `assets/js/admin-chunks/` and `assets/css/admin.css` (the dashboard): `chat-ui/src/admin/main.tsx` and the files it imports.

To rebuild them with Node.js 20 or newer (the steps are also in `chat-ui/BUILD.md`):

`cd chat-ui`
`npm ci`
`npm run build`
`npm run build:admin`

`npm run build` writes the widget files and `npm run build:admin` the dashboard files, with Vite; the settings are the `vite.*.config.ts` and `tailwind.*.ts` files in `chat-ui/`.

The same source is public at https://github.com/AlphaStudioSrl/alpharecall, where each plugin version is tagged.

== Third-party libraries ==

The compiled scripts include open source libraries, all under GPL-compatible licences: mostly MIT or ISC, Leaflet BSD-2-Clause, Protomaps, PMTiles and highlight.js BSD-3-Clause, DOMPurify MPL-2.0 or Apache-2.0, the Tambo SDK and Streamdown Apache-2.0. Their code is not modified and not copied into the plugin as source: `npm ci` downloads the exact versions listed in `chat-ui/package-lock.json` and the build compiles them into the scripts. For every file in `assets/js/`, `chat-ui/BUNDLE-SOURCES.md` lists the source files of `chat-ui/src/` and the libraries, with their versions, it is compiled from; `chat-ui/THIRD-PARTY-LICENSES.md` carries the licence texts; the FAQ "Which libraries are compiled into the scripts?" links each library's public source repository.

The Lexend and Manrope font files in `assets/assets/` (SIL Open Font License 1.1) come from @fontsource-variable/lexend 5.3.1 and @fontsource-variable/manrope 5.3.2: https://github.com/fontsource/font-files (the typefaces themselves: https://github.com/googlefonts/lexend and https://github.com/sharanda/manrope).

== Installation ==

1. Install the plugin from **Plugins > Add New** (search for "AlphaRecall") or upload the zip, then activate it.
2. Open **AlphaRecall** in the admin menu.
3. Read what the service receives, enter your company name, Italian VAT number (partita IVA) and billing address, tick the two Terms boxes and click **Connect**. Your account is created and linked to this site.
4. Follow the short setup: the content the assistant learns from and how the chat looks. The chat is on your site as soon as the setup ends; in **Customization**, "Who sees the chat" lets you keep it to yourself (Test) until you are ready.

The site must be reachable from the internet while connecting: the service calls it back to confirm the request.

== Frequently Asked Questions ==

= Do I need an account? =

Yes. Connecting the site creates it, with a free trial. For now the service is for businesses in Italy: the account needs an Italian VAT number (partita IVA) and billing address.

= Does the plugin send anything before I connect? =

No. Until an administrator agrees on the connection screen it makes no request to AlphaRecall or any other service, and the widget is not shown.

= Will it slow down my site? =

No. A page loads only the chat button, a 17 KB script that never blocks it. The chat is fetched while the page is idle and starts when a visitor reaches for it.

= Which languages does it speak? =

The assistant answers in the language the visitor writes in. The dashboard is in Italian and English, and every text of the widget can be edited from it.

= Do I need WooCommerce? =

No. The assistant works on any WordPress site. With WooCommerce active you can turn on the store features under Integrations and channels.

= What happens when the trial ends? =

The assistant stops answering and the widget is hidden until you choose a plan, at any time from Settings. The plugin keeps its settings.

= Which content does the assistant learn from? =

Only what you select in **Training**: published pages, posts and products, FAQs and uploaded documents. You can exclude pages and resync at any time.

= Can a person take over a conversation? =

Yes. From **Messages** you can reply yourself; the assistant pauses while a person handles the chat. Team members can be notified by e-mail and, on the Business plan, soon on Telegram or Slack.

= Is it GDPR friendly? =

The widget asks for consent before it stores contact details; you can link your privacy notice, set retention periods, and manage or delete a visitor's data from the dashboard. Whether your site complies with the law depends on how you use it: check your privacy notice with your advisor.

= Does the widget show a "Powered by" link? =

Only if you ask for it: the checkbox on the connection screen is optional and off by default. Turn it off or on at any time in **Customization**, on any plan. Developers can also return `true` or `false` from the `alpharecall_show_attribution` filter.

= Where is my data and how do I delete it? =

The AlphaRecall service stores conversations, requests and synced content. Delete single conversations and visitors from the dashboard, or ask AlphaRecall to delete the whole account at the contact in the Privacy Policy. Deleting the plugin from WordPress removes its local settings and caches.

= Can I build the scripts myself? =

Yes. The sources are in `chat-ui/`; the "Source code" section above lists the steps.

= Which libraries are compiled into the scripts? =

The libraries compiled into the scripts, each with the public repository of its source code:

* @date-fns/tz: https://github.com/date-fns/tz
* @dnd-kit/accessibility, @dnd-kit/core, @dnd-kit/sortable, @dnd-kit/utilities: https://github.com/clauderic/dnd-kit
* @floating-ui/core, @floating-ui/dom, @floating-ui/react-dom, @floating-ui/utils: https://github.com/floating-ui/floating-ui
* @mapbox/point-geometry: https://github.com/mapbox/point-geometry
* @mapbox/vector-tile: https://github.com/mapbox/vector-tile-js
* @protomaps/basemaps: https://github.com/protomaps/basemaps
* @radix-ui/number, @radix-ui/primitive, @radix-ui/react-arrow, @radix-ui/react-checkbox, @radix-ui/react-collection, @radix-ui/react-compose-refs, @radix-ui/react-context, @radix-ui/react-dialog, @radix-ui/react-direction, @radix-ui/react-dismissable-layer, @radix-ui/react-dropdown-menu, @radix-ui/react-focus-guards, @radix-ui/react-focus-scope, @radix-ui/react-id, @radix-ui/react-label, @radix-ui/react-menu, @radix-ui/react-popover, @radix-ui/react-popper, @radix-ui/react-portal, @radix-ui/react-presence, @radix-ui/react-primitive, @radix-ui/react-roving-focus, @radix-ui/react-select, @radix-ui/react-separator, @radix-ui/react-slot, @radix-ui/react-switch, @radix-ui/react-tabs, @radix-ui/react-use-callback-ref, @radix-ui/react-use-controllable-state, @radix-ui/react-use-escape-keydown, @radix-ui/react-use-layout-effect, @radix-ui/react-use-previous, @radix-ui/react-use-size, @radix-ui/react-visually-hidden: https://github.com/radix-ui/primitives
* @standard-community/standard-json: https://github.com/standard-community/standard-json
* @tambo-ai/react: https://github.com/tambo-ai/tambo
* @tambo-ai/typescript-sdk: https://github.com/tambo-ai/typescript-sdk
* @tanstack/query-core, @tanstack/react-query: https://github.com/TanStack/query
* @ungap/structured-clone: https://github.com/ungap/structured-clone
* aria-hidden: https://github.com/theKashey/aria-hidden
* bail: https://github.com/wooorm/bail
* boneyard-js: https://github.com/0xGF/boneyard
* ccount: https://github.com/wooorm/ccount
* class-variance-authority: https://github.com/joe-bell/cva
* clsx: https://github.com/lukeed/clsx
* color2k: https://github.com/ricokahler/color2k
* comma-separated-tokens: https://github.com/wooorm/comma-separated-tokens
* d3-array: https://github.com/d3/d3-array
* d3-color: https://github.com/d3/d3-color
* d3-format: https://github.com/d3/d3-format
* d3-interpolate: https://github.com/d3/d3-interpolate
* d3-path: https://github.com/d3/d3-path
* d3-scale: https://github.com/d3/d3-scale
* d3-shape: https://github.com/d3/d3-shape
* d3-time-format: https://github.com/d3/d3-time-format
* d3-time: https://github.com/d3/d3-time
* date-fns: https://github.com/date-fns/date-fns
* decimal.js-light: https://github.com/MikeMcl/decimal.js-light
* decode-named-character-reference: https://github.com/wooorm/decode-named-character-reference
* devlop: https://github.com/wooorm/devlop
* dompurify: https://github.com/cure53/DOMPurify
* entities: https://github.com/fb55/entities
* escape-string-regexp: https://github.com/sindresorhus/escape-string-regexp
* estree-util-is-identifier-name: https://github.com/syntax-tree/estree-util-is-identifier-name
* eventemitter3: https://github.com/primus/eventemitter3
* extend: https://github.com/justmoon/node-extend
* fast-equals: https://github.com/planttheidea/fast-equals
* framer-motion, motion-dom, motion-utils: https://github.com/motiondivision/motion
* get-nonce: https://github.com/theKashey/get-nonce
* hast-util-from-parse5: https://github.com/syntax-tree/hast-util-from-parse5
* hast-util-parse-selector: https://github.com/syntax-tree/hast-util-parse-selector
* hast-util-raw: https://github.com/syntax-tree/hast-util-raw
* hast-util-sanitize: https://github.com/syntax-tree/hast-util-sanitize
* hast-util-to-jsx-runtime: https://github.com/syntax-tree/hast-util-to-jsx-runtime
* hast-util-to-parse5: https://github.com/syntax-tree/hast-util-to-parse5
* hast-util-whitespace: https://github.com/syntax-tree/hast-util-whitespace
* hastscript: https://github.com/syntax-tree/hastscript
* highlight.js: https://github.com/highlightjs/highlight.js
* html-void-elements: https://github.com/wooorm/html-void-elements
* inline-style-parser: https://github.com/remarkablemark/inline-style-parser
* internmap: https://github.com/mbostock/internmap
* is-plain-obj: https://github.com/sindresorhus/is-plain-obj
* kdbush: https://github.com/mourner/kdbush
* leaflet: https://github.com/Leaflet/Leaflet
* lodash: https://github.com/lodash/lodash
* longest-streak: https://github.com/wooorm/longest-streak
* lucide-react: https://github.com/lucide-icons/lucide
* markdown-table: https://github.com/wooorm/markdown-table
* marked: https://github.com/markedjs/marked
* mdast-util-find-and-replace: https://github.com/syntax-tree/mdast-util-find-and-replace
* mdast-util-from-markdown: https://github.com/syntax-tree/mdast-util-from-markdown
* mdast-util-gfm-autolink-literal: https://github.com/syntax-tree/mdast-util-gfm-autolink-literal
* mdast-util-gfm-footnote: https://github.com/syntax-tree/mdast-util-gfm-footnote
* mdast-util-gfm-strikethrough: https://github.com/syntax-tree/mdast-util-gfm-strikethrough
* mdast-util-gfm-table: https://github.com/syntax-tree/mdast-util-gfm-table
* mdast-util-gfm-task-list-item: https://github.com/syntax-tree/mdast-util-gfm-task-list-item
* mdast-util-gfm: https://github.com/syntax-tree/mdast-util-gfm
* mdast-util-phrasing: https://github.com/syntax-tree/mdast-util-phrasing
* mdast-util-to-hast: https://github.com/syntax-tree/mdast-util-to-hast
* mdast-util-to-markdown: https://github.com/syntax-tree/mdast-util-to-markdown
* mdast-util-to-string: https://github.com/syntax-tree/mdast-util-to-string
* micromark, micromark-core-commonmark, micromark-factory-destination, micromark-factory-label, micromark-factory-space, micromark-factory-title, micromark-factory-whitespace, micromark-util-character, micromark-util-chunked, micromark-util-classify-character, micromark-util-combine-extensions, micromark-util-decode-numeric-character-reference, micromark-util-decode-string, micromark-util-html-tag-name, micromark-util-normalize-identifier, micromark-util-resolve-all, micromark-util-sanitize-uri, micromark-util-subtokenize: https://github.com/micromark/micromark
* micromark-extension-gfm-autolink-literal: https://github.com/micromark/micromark-extension-gfm-autolink-literal
* micromark-extension-gfm-footnote: https://github.com/micromark/micromark-extension-gfm-footnote
* micromark-extension-gfm-strikethrough: https://github.com/micromark/micromark-extension-gfm-strikethrough
* micromark-extension-gfm-table: https://github.com/micromark/micromark-extension-gfm-table
* micromark-extension-gfm-task-list-item: https://github.com/micromark/micromark-extension-gfm-task-list-item
* micromark-extension-gfm: https://github.com/micromark/micromark-extension-gfm
* parse5: https://github.com/inikulin/parse5
* pbf: https://github.com/mapbox/pbf
* pmtiles: https://github.com/protomaps/pmtiles
* potpack: https://github.com/mapbox/potpack
* prop-types: https://github.com/facebook/prop-types
* property-information: https://github.com/wooorm/property-information
* protomaps-leaflet: https://github.com/protomaps/protomaps-leaflet
* quansync: https://github.com/quansync-dev/quansync
* rbush: https://github.com/mourner/rbush
* react, react-dom, react-is, scheduler: https://github.com/facebook/react
* react-day-picker: https://github.com/gpbl/react-day-picker
* react-remove-scroll-bar: https://github.com/theKashey/react-remove-scroll-bar
* react-remove-scroll: https://github.com/theKashey/react-remove-scroll
* react-smooth: https://github.com/recharts/react-smooth
* react-style-singleton: https://github.com/theKashey/react-style-singleton
* recharts-scale: https://github.com/recharts/recharts-scale
* recharts: https://github.com/recharts/recharts
* rehype-harden: https://github.com/vercel-labs/markdown-sanitizers
* rehype-raw: https://github.com/rehypejs/rehype-raw
* rehype-sanitize: https://github.com/rehypejs/rehype-sanitize
* remark-gfm: https://github.com/remarkjs/remark-gfm
* remark-parse: https://github.com/remarkjs/remark
* remark-rehype: https://github.com/remarkjs/remark-rehype
* remend, streamdown: https://github.com/vercel/streamdown
* sonner: https://github.com/emilkowalski/sonner
* space-separated-tokens: https://github.com/wooorm/space-separated-tokens
* style-to-js: https://github.com/remarkablemark/style-to-js
* style-to-object: https://github.com/remarkablemark/style-to-object
* supercluster: https://github.com/mapbox/supercluster
* tailwind-merge: https://github.com/dcastil/tailwind-merge
* tiny-invariant: https://github.com/alexreardon/tiny-invariant
* trim-lines: https://github.com/wooorm/trim-lines
* trough: https://github.com/wooorm/trough
* tslib: https://github.com/Microsoft/tslib
* unified: https://github.com/unifiedjs/unified
* unist-util-is: https://github.com/syntax-tree/unist-util-is
* unist-util-position: https://github.com/syntax-tree/unist-util-position
* unist-util-stringify-position: https://github.com/syntax-tree/unist-util-stringify-position
* unist-util-visit-parents: https://github.com/syntax-tree/unist-util-visit-parents
* unist-util-visit: https://github.com/syntax-tree/unist-util-visit
* use-callback-ref: https://github.com/theKashey/use-callback-ref
* use-debounce: https://github.com/xnimorz/use-debounce
* use-sidecar: https://github.com/theKashey/use-sidecar
* vfile-location: https://github.com/vfile/vfile-location
* vfile-message: https://github.com/vfile/vfile-message
* vfile: https://github.com/vfile/vfile
* victory-vendor: https://github.com/FormidableLabs/victory
* web-namespaces: https://github.com/wooorm/web-namespaces
* zod-to-json-schema: https://github.com/StefanTerdell/zod-to-json-schema
* zod: https://github.com/colinhacks/zod
* zwitch: https://github.com/wooorm/zwitch

== Screenshots ==

1. The chat on your site: an answer from your own pages, with its sources and (on paid plans) suggested next questions.
2. Today: who is waiting for a person, appointments to confirm, new requests and unanswered questions.
3. Messages: every conversation; take over and reply yourself.
4. Requests: appointments, quotes, callbacks and contacts from the chat, on a board you update by dragging.
5. Training: what the assistant knows, what it could not answer and the content it learns from.
6. Customization: colors, avatar, texts and suggested questions, with a live preview.

== Changelog ==

= 0.8.11 =
* Before a site's first paid plan, the Piano page sends a six-digit code to the administrator's e-mail (editable); the checkout opens once it is confirmed. Renewals and plan changes are never asked.
* Impostazioni > Privacy e dati has a ready-made text for your privacy policy, copied with its bold headings, that names the providers who process the chat's messages.
* Every assistant message carries a machine-readable AI mark (`data-ai-generated`), and every answer stream says the answer is AI-generated; no setting removes it.
* The chat's memory in the visitor's browser expires after 90 days, or the site's shorter retention, on any page.
* A free trial that ended more than 30 days ago can have its data deleted, after one warning e-mail a week before (switched off for now).


Earlier versions are listed in `changelog.txt`, in the plugin folder.
