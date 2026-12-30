'use strict';
/* Замінники Node для демо в браузері: база в пам'яті (sql.js), решта рівно стільки, скільки просить програма. */
const NODE = {
  path: { join: (...a) => a.join('/') },
  fs: { mkdirSync() {}, writeFileSync() {}, rmSync() {}, existsSync: (f) => /welcome\.jpg$/.test(f) },
  crypto: (() => {
    // у демо немає таємниць: PIN тут лише вигадані, тож вистачає простого змішування
    const mix = (s) => { let out = ''; for (let k = 1; out.length < 64; k += 1) { let h = 2166136261 ^ (k * 16777619); for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); out += ((h ^ (h >>> 15)) >>> 0).toString(16).padStart(8, '0'); } return out.slice(0, 64); };
    const hex = (h) => ({ h, toString: () => h });
    return {
      createHash: () => { let t = ''; const o = { update: (s) => { t += s; return o; }, digest: () => mix(t) }; return o; },
      randomBytes: (n) => hex([...self.crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, '0')).join('')),
      scryptSync: (pin, salt) => hex(mix(`${salt}|${pin}`)), timingSafeEqual: (a, b) => a.h === b.h,
    };
  })(),
  xlsx: { read() { throw new (load('errors').UserError)('У цьому демо файли не завантажуються'); }, utils: {} },
};
var __dirname = '';
self.Buffer = { from: (h) => ({ h, toString: () => h }) };

/** Той самий інтерфейс, що й better-sqlite3, але над sql.js. */
function makeDatabase(SQL) {
  const clean = (v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v);
  return class Database {
    constructor() { this.memory = true; this.db = new SQL.Database(); this.kept = new Map(); this.deep = 0; }
    prepare(sql) {
      let s = this.kept.get(sql); if (s) return s;
      const st = this.db.prepare(sql), db = this.db;
      const bind = (a) => { const [o] = a; if (a.length === 1 && o && typeof o === 'object' && !Array.isArray(o)) st.bind(Object.fromEntries(Object.entries(o).map(([k, v]) => ['@' + k, clean(v)]))); else st.bind(a.flat().map(clean)); };
      s = {
        all: (...a) => { bind(a); const out = []; while (st.step()) out.push(st.getAsObject()); st.reset(); return out; },
        get: (...a) => { bind(a); const r = st.step() ? st.getAsObject() : undefined; st.reset(); return r; },
        run: (...a) => { bind(a); try { st.step(); } finally { st.reset(); } return { changes: db.getRowsModified(), get lastInsertRowid() { return db.exec('SELECT last_insert_rowid()')[0].values[0][0]; } }; },
      };
      this.kept.set(sql, s); return s;
    }
    exec(sql) { this.db.exec(sql); return this; }
    pragma(p) { if (p.startsWith('table_info')) { const st = this.db.prepare(`PRAGMA ${p}`), out = []; while (st.step()) out.push(st.getAsObject()); st.free(); return out; } if (!p.startsWith('journal')) this.db.exec(`PRAGMA ${p}`); return []; }
    transaction(fn) {
      return (...a) => {
        const n = this.deep, [on, ok, no] = n ? [`SAVEPOINT s${n}`, `RELEASE s${n}`, `ROLLBACK TO s${n}; RELEASE s${n}`] : ['BEGIN', 'COMMIT', 'ROLLBACK'];
        this.db.exec(on); this.deep += 1;
        try { const r = fn(...a); this.db.exec(ok); return r; } catch (e) { this.db.exec(no); throw e; } finally { this.deep -= 1; }
      };
    }
  };
}
const MODS = {}, HAVE = {};
function load(name) {
  if (HAVE[name]) return HAVE[name].exports;
  const m = (HAVE[name] = { exports: {} });
  MODS[name]((r) => { const k = r.replace(/^\.\//, '').replace(/\.(js|json)$/, ''); if (r.startsWith('./')) return load(k); if (NODE[r]) return NODE[r]; throw new Error('немає модуля ' + r); }, m, m.exports);
  return m.exports;
}

NODE.grammy = (() => {
const filterQueryCache = new Map();
function matchFilter(filter) {
    const queries = Array.isArray(filter) ? filter : [
        filter
    ];
    const key = queries.join(",");
    const predicate = filterQueryCache.get(key) ?? (()=>{
        const parsed = parse(queries);
        const pred = compile(parsed);
        filterQueryCache.set(key, pred);
        return pred;
    })();
    return (ctx)=>predicate(ctx);
}
function parse(filter) {
    return Array.isArray(filter) ? filter.map((q)=>q.split(":")) : [
        filter.split(":")
    ];
}
function compile(parsed) {
    const preprocessed = parsed.flatMap((q)=>check(q, preprocess(q)));
    const ltree = treeify(preprocessed);
    const predicate = arborist(ltree);
    return (ctx)=>!!predicate(ctx.update, ctx);
}
function preprocess(filter) {
    const valid = UPDATE_KEYS;
    const expanded = [
        filter
    ].flatMap((q)=>{
        const [l1, l2, l3] = q;
        if (!(l1 in L1_SHORTCUTS)) return [
            q
        ];
        if (!l1 && !l2 && !l3) return [
            q
        ];
        const targets = L1_SHORTCUTS[l1];
        const expanded = targets.map((s)=>[
                s,
                l2,
                l3
            ]);
        if (l2 === undefined) return expanded;
        if (l2 in L2_SHORTCUTS && (l2 || l3)) return expanded;
        return expanded.filter(([s])=>!!valid[s]?.[l2]);
    }).flatMap((q)=>{
        const [l1, l2, l3] = q;
        if (!(l2 in L2_SHORTCUTS)) return [
            q
        ];
        if (!l2 && !l3) return [
            q
        ];
        const targets = L2_SHORTCUTS[l2];
        const expanded = targets.map((s)=>[
                l1,
                s,
                l3
            ]);
        if (l3 === undefined) return expanded;
        return expanded.filter(([, s])=>!!valid[l1]?.[s]?.[l3]);
    });
    if (expanded.length === 0) {
        throw new Error(`Shortcuts in '${filter.join(":")}' do not expand to any valid filter query`);
    }
    return expanded;
}
function check(original, preprocessed) {
    if (preprocessed.length === 0) throw new Error("Empty filter query given");
    const errors = preprocessed.map(checkOne).filter((r)=>r !== true);
    if (errors.length === 0) return preprocessed;
    else if (errors.length === 1) throw new Error(errors[0]);
    else {
        throw new Error(`Invalid filter query '${original.join(":")}'. There are ${errors.length} errors after expanding the contained shortcuts: ${errors.join("; ")}`);
    }
}
function checkOne(filter) {
    const [l1, l2, l3, ...n] = filter;
    if (l1 === undefined) return "Empty filter query given";
    if (!(l1 in UPDATE_KEYS)) {
        const permitted = Object.keys(UPDATE_KEYS);
        return `Invalid L1 filter '${l1}' given in '${filter.join(":")}'. \
Permitted values are: ${permitted.map((k)=>`'${k}'`).join(", ")}.`;
    }
    if (l2 === undefined) return true;
    const l1Obj = UPDATE_KEYS[l1];
    if (!(l2 in l1Obj)) {
        const permitted = Object.keys(l1Obj);
        return `Invalid L2 filter '${l2}' given in '${filter.join(":")}'. \
Permitted values are: ${permitted.map((k)=>`'${k}'`).join(", ")}.`;
    }
    if (l3 === undefined) return true;
    const l2Obj = l1Obj[l2];
    if (!(l3 in l2Obj)) {
        const permitted = Object.keys(l2Obj);
        return `Invalid L3 filter '${l3}' given in '${filter.join(":")}'. ${permitted.length === 0 ? `No further filtering is possible after '${l1}:${l2}'.` : `Permitted values are: ${permitted.map((k)=>`'${k}'`).join(", ")}.`}`;
    }
    if (n.length === 0) return true;
    return `Cannot filter further than three levels, ':${n.join(":")}' is invalid!`;
}
function treeify(paths) {
    const tree = {};
    for (const [l1, l2, l3] of paths){
        const subtree = tree[l1] ??= {};
        if (l2 !== undefined) {
            const set = subtree[l2] ??= new Set();
            if (l3 !== undefined) set.add(l3);
        }
    }
    return tree;
}
function or(left, right) {
    return (obj, ctx)=>left(obj, ctx) || right(obj, ctx);
}
function concat(get, test) {
    return (obj, ctx)=>{
        const nextObj = get(obj, ctx);
        return nextObj && test(nextObj, ctx);
    };
}
function leaf(pred) {
    return (obj, ctx)=>pred(obj, ctx) != null;
}
function arborist(tree) {
    const l1Predicates = Object.entries(tree).map(([l1, subtree])=>{
        const l1Pred = (obj)=>obj[l1];
        const l2Predicates = Object.entries(subtree).map(([l2, set])=>{
            const l2Pred = (obj)=>obj[l2];
            const l3Predicates = Array.from(set).map((l3)=>{
                const l3Pred = l3 === "me" ? (obj, ctx)=>{
                    const me = ctx.me.id;
                    return testMaybeArray(obj, (u)=>u.id === me);
                } : (obj)=>testMaybeArray(obj, (e)=>e[l3] || e.type === l3);
                return l3Pred;
            });
            return l3Predicates.length === 0 ? leaf(l2Pred) : concat(l2Pred, l3Predicates.reduce(or));
        });
        return l2Predicates.length === 0 ? leaf(l1Pred) : concat(l1Pred, l2Predicates.reduce(or));
    });
    if (l1Predicates.length === 0) {
        throw new Error("Cannot create filter function for empty query");
    }
    return l1Predicates.reduce(or);
}
function testMaybeArray(t, pred) {
    const p = (x)=>x != null && pred(x);
    return Array.isArray(t) ? t.some(p) : p(t);
}
const ENTITY_KEYS = {
    mention: {},
    hashtag: {},
    cashtag: {},
    bot_command: {},
    url: {},
    email: {},
    phone_number: {},
    bank_card_number: {},
    ton_address: {},
    bold: {},
    italic: {},
    underline: {},
    strikethrough: {},
    spoiler: {},
    blockquote: {},
    expandable_blockquote: {},
    code: {},
    pre: {},
    text_link: {},
    text_mention: {},
    custom_emoji: {},
    date_time: {}
};
const USER_KEYS = {
    me: {},
    is_bot: {},
    is_premium: {},
    added_to_attachment_menu: {}
};
const FORWARD_ORIGIN_KEYS = {
    user: {},
    hidden_user: {},
    chat: {},
    channel: {}
};
const STICKER_KEYS = {
    is_video: {},
    is_animated: {},
    premium_animation: {}
};
const REACTION_KEYS = {
    emoji: {},
    custom_emoji: {},
    paid: {}
};
const GIFT_INFO_KEYS = {
    can_be_upgraded: {},
    is_upgrade_separate: {},
    is_private: {}
};
const WIDGET_KEYS = {
    id: {},
    public_data: {},
    chat_data: {}
};
const COMMON_MESSAGE_KEYS = {
    forward_origin: FORWARD_ORIGIN_KEYS,
    is_topic_message: {},
    is_automatic_forward: {},
    guest_query_id: {},
    business_connection_id: {},
    text: {},
    rich_message: {},
    animation: {},
    audio: {},
    document: {},
    live_photo: {},
    paid_media: {},
    photo: {},
    sticker: STICKER_KEYS,
    story: {},
    video: {},
    video_note: {},
    voice: {},
    widget: WIDGET_KEYS,
    contact: {},
    dice: {},
    game: {},
    poll: {},
    venue: {},
    location: {},
    entities: ENTITY_KEYS,
    caption_entities: ENTITY_KEYS,
    caption: {},
    link_preview_options: {
        url: {},
        prefer_small_media: {},
        prefer_large_media: {},
        show_above_text: {}
    },
    effect_id: {},
    paid_star_count: {},
    has_media_spoiler: {},
    new_chat_title: {},
    new_chat_photo: {},
    delete_chat_photo: {},
    message_auto_delete_timer_changed: {},
    pinned_message: {},
    invoice: {},
    proximity_alert_triggered: {},
    chat_background_set: {},
    giveaway_created: {},
    giveaway: {
        only_new_members: {},
        has_public_winners: {}
    },
    giveaway_winners: {
        only_new_members: {},
        was_refunded: {}
    },
    giveaway_completed: {},
    ton_wallet_transfer: {},
    gift: GIFT_INFO_KEYS,
    gift_upgrade_sent: GIFT_INFO_KEYS,
    unique_gift: {
        transfer_star_count: {},
        text: {},
        is_private: {}
    },
    paid_message_price_changed: {},
    paid_messages_waived: {},
    video_chat_scheduled: {},
    video_chat_started: {},
    video_chat_ended: {},
    video_chat_participants_invited: {},
    web_app_data: {}
};
const MESSAGE_KEYS = {
    ...COMMON_MESSAGE_KEYS,
    direct_messages_topic: {},
    chat_owner_left: {
        new_owner: {}
    },
    chat_owner_changed: {},
    new_chat_members: USER_KEYS,
    community_chat_joined: {},
    left_chat_member: USER_KEYS,
    group_chat_created: {},
    supergroup_chat_created: {},
    migrate_to_chat_id: {},
    migrate_from_chat_id: {},
    successful_payment: {},
    refunded_payment: {},
    users_shared: {},
    chat_shared: {},
    connected_website: {},
    managed_bot_created: {},
    write_access_allowed: {},
    passport_data: {},
    boost_added: {},
    forum_topic_created: {
        is_name_implicit: {}
    },
    forum_topic_edited: {
        name: {},
        icon_custom_emoji_id: {}
    },
    forum_topic_closed: {},
    forum_topic_reopened: {},
    general_forum_topic_hidden: {},
    general_forum_topic_unhidden: {},
    checklist: {
        others_can_add_tasks: {},
        others_can_mark_tasks_as_done: {}
    },
    checklist_tasks_done: {},
    checklist_tasks_added: {},
    community_chat_added: {},
    community_chat_removed: {},
    poll_option_added: {},
    poll_option_deleted: {},
    suggested_post_info: {},
    suggested_post_approved: {},
    suggested_post_approval_failed: {},
    suggested_post_declined: {},
    suggested_post_paid: {},
    suggested_post_refunded: {},
    sender_boost_count: {}
};
const CHANNEL_POST_KEYS = {
    ...COMMON_MESSAGE_KEYS,
    channel_chat_created: {},
    direct_message_price_changed: {},
    is_paid_post: {}
};
const BUSINESS_CONNECTION_KEYS = {
    can_reply: {},
    is_enabled: {}
};
const MESSAGE_REACTION_KEYS = {
    old_reaction: REACTION_KEYS,
    new_reaction: REACTION_KEYS
};
const MESSAGE_REACTION_COUNT_UPDATED_KEYS = {
    reactions: REACTION_KEYS
};
const CALLBACK_QUERY_KEYS = {
    data: {},
    game_short_name: {}
};
const WIDGET_QUERY_TYPE_KEYS = {
    data: {},
    sign_data: {},
    sent_transaction: {}
};
const WIDGET_QUERY_KEYS = {
    type: WIDGET_QUERY_TYPE_KEYS,
    widget_id: {}
};
const CHAT_MEMBER_UPDATED_KEYS = {
    from: USER_KEYS
};
const UPDATE_KEYS = {
    message: MESSAGE_KEYS,
    edited_message: MESSAGE_KEYS,
    channel_post: CHANNEL_POST_KEYS,
    edited_channel_post: CHANNEL_POST_KEYS,
    business_connection: BUSINESS_CONNECTION_KEYS,
    business_message: MESSAGE_KEYS,
    edited_business_message: MESSAGE_KEYS,
    deleted_business_messages: {},
    guest_message: MESSAGE_KEYS,
    stopped_message_generation: {},
    inline_query: {},
    chosen_inline_result: {},
    callback_query: CALLBACK_QUERY_KEYS,
    widget_query: WIDGET_QUERY_KEYS,
    shared_widget_query: {
        type: WIDGET_QUERY_TYPE_KEYS
    },
    shipping_query: {},
    pre_checkout_query: {},
    poll: {},
    poll_answer: {},
    my_chat_member: CHAT_MEMBER_UPDATED_KEYS,
    chat_member: CHAT_MEMBER_UPDATED_KEYS,
    managed_bot: {},
    chat_join_request: {},
    message_reaction: MESSAGE_REACTION_KEYS,
    message_reaction_count: MESSAGE_REACTION_COUNT_UPDATED_KEYS,
    chat_boost: {},
    removed_chat_boost: {},
    purchased_paid_media: {},
    subscription: {
        state: {
            canceled: {},
            active: {},
            failed: {}
        }
    }
};
const L1_SHORTCUTS = {
    "": [
        "message",
        "channel_post"
    ],
    msg: [
        "message",
        "channel_post"
    ],
    edit: [
        "edited_message",
        "edited_channel_post"
    ]
};
const L2_SHORTCUTS = {
    "": [
        "entities",
        "caption_entities"
    ],
    media: [
        "photo",
        "live_photo",
        "video"
    ],
    file: [
        "photo",
        "live_photo",
        "animation",
        "audio",
        "document",
        "video",
        "video_note",
        "voice",
        "sticker"
    ]
};
const checker = {
    filterQuery (filter) {
        const pred = matchFilter(filter);
        return (ctx)=>pred(ctx);
    },
    text (trigger) {
        const hasText = checker.filterQuery([
            ":text",
            ":caption"
        ]);
        const trg = triggerFn(trigger);
        return (ctx)=>{
            if (!hasText(ctx)) return false;
            const msg = ctx.message ?? ctx.channelPost;
            const txt = msg.text ?? msg.caption;
            return match(ctx, txt, trg);
        };
    },
    command (command) {
        const hasEntities = checker.filterQuery(":entities:bot_command");
        const atCommands = new Set();
        const noAtCommands = new Set();
        toArray(command).forEach((cmd)=>{
            if (cmd.startsWith("/")) {
                throw new Error(`Do not include '/' when registering command handlers (use '${cmd.substring(1)}' not '${cmd}')`);
            }
            const set = cmd.includes("@") ? atCommands : noAtCommands;
            set.add(cmd);
        });
        return (ctx)=>{
            if (!hasEntities(ctx)) return false;
            const msg = ctx.message ?? ctx.channelPost;
            const txt = msg.text ?? msg.caption;
            return msg.entities.some((e)=>{
                if (e.type !== "bot_command") return false;
                if (e.offset !== 0) return false;
                const cmd = txt.substring(1, e.length);
                if (noAtCommands.has(cmd) || atCommands.has(cmd)) {
                    ctx.match = txt.substring(cmd.length + 1).trimStart();
                    return true;
                }
                const index = cmd.indexOf("@");
                if (index === -1) return false;
                const atTarget = cmd.substring(index + 1).toLowerCase();
                const { username, active_usernames } = ctx.me;
                if (atTarget !== username?.toLowerCase() && !active_usernames?.some((u)=>u.toLowerCase() === atTarget)) return false;
                const atCommand = cmd.substring(0, index);
                if (noAtCommands.has(atCommand)) {
                    ctx.match = txt.substring(cmd.length + 1).trimStart();
                    return true;
                }
                return false;
            });
        };
    },
    reaction (reaction) {
        const hasMessageReaction = checker.filterQuery("message_reaction");
        const normalized = typeof reaction === "string" ? [
            {
                type: "emoji",
                emoji: reaction
            }
        ] : (Array.isArray(reaction) ? reaction : [
            reaction
        ]).map((emoji)=>typeof emoji === "string" ? {
                type: "emoji",
                emoji
            } : emoji);
        const emoji = new Set(normalized.filter((r)=>r.type === "emoji").map((r)=>r.emoji));
        const customEmoji = new Set(normalized.filter((r)=>r.type === "custom_emoji").map((r)=>r.custom_emoji_id));
        const paid = normalized.some((r)=>r.type === "paid");
        return (ctx)=>{
            if (!hasMessageReaction(ctx)) return false;
            const { old_reaction, new_reaction } = ctx.messageReaction;
            for (const reaction of new_reaction){
                let isOld = false;
                if (reaction.type === "emoji") {
                    for (const old of old_reaction){
                        if (old.type !== "emoji") continue;
                        if (old.emoji === reaction.emoji) {
                            isOld = true;
                            break;
                        }
                    }
                } else if (reaction.type === "custom_emoji") {
                    for (const old of old_reaction){
                        if (old.type !== "custom_emoji") continue;
                        if (old.custom_emoji_id === reaction.custom_emoji_id) {
                            isOld = true;
                            break;
                        }
                    }
                } else if (reaction.type === "paid") {
                    for (const old of old_reaction){
                        if (old.type !== "paid") continue;
                        isOld = true;
                        break;
                    }
                } else {}
                if (isOld) continue;
                if (reaction.type === "emoji") {
                    if (emoji.has(reaction.emoji)) return true;
                } else if (reaction.type === "custom_emoji") {
                    if (customEmoji.has(reaction.custom_emoji_id)) return true;
                } else if (reaction.type === "paid") {
                    if (paid) return true;
                } else {
                    return true;
                }
            }
            return false;
        };
    },
    chatType (chatType) {
        const set = new Set(toArray(chatType));
        return (ctx)=>ctx.chat?.type !== undefined && set.has(ctx.chat.type);
    },
    callbackQuery (trigger) {
        const hasCallbackQuery = checker.filterQuery("callback_query:data");
        const trg = triggerFn(trigger);
        return (ctx)=>hasCallbackQuery(ctx) && match(ctx, ctx.callbackQuery.data, trg);
    },
    widgetQuery (trigger) {
        const hasWidgetQuery = checker.filterQuery("widget_query");
        const trg = triggerFn(trigger);
        return (ctx)=>hasWidgetQuery(ctx) && match(ctx, ctx.widgetQuery.data, trg);
    },
    sharedWidgetQuery (trigger) {
        const hasSharedWidgetQuery = checker.filterQuery("shared_widget_query");
        const trg = triggerFn(trigger);
        return (ctx)=>hasSharedWidgetQuery(ctx) && match(ctx, ctx.sharedWidgetQuery.data, trg);
    },
    gameQuery (trigger) {
        const hasGameQuery = checker.filterQuery("callback_query:game_short_name");
        const trg = triggerFn(trigger);
        return (ctx)=>hasGameQuery(ctx) && match(ctx, ctx.callbackQuery.game_short_name, trg);
    },
    inlineQuery (trigger) {
        const hasInlineQuery = checker.filterQuery("inline_query");
        const trg = triggerFn(trigger);
        return (ctx)=>hasInlineQuery(ctx) && match(ctx, ctx.inlineQuery.query, trg);
    },
    chosenInlineResult (trigger) {
        const hasChosenInlineResult = checker.filterQuery("chosen_inline_result");
        const trg = triggerFn(trigger);
        return (ctx)=>hasChosenInlineResult(ctx) && match(ctx, ctx.chosenInlineResult.result_id, trg);
    },
    preCheckoutQuery (trigger) {
        const hasPreCheckoutQuery = checker.filterQuery("pre_checkout_query");
        const trg = triggerFn(trigger);
        return (ctx)=>hasPreCheckoutQuery(ctx) && match(ctx, ctx.preCheckoutQuery.invoice_payload, trg);
    },
    shippingQuery (trigger) {
        const hasShippingQuery = checker.filterQuery("shipping_query");
        const trg = triggerFn(trigger);
        return (ctx)=>hasShippingQuery(ctx) && match(ctx, ctx.shippingQuery.invoice_payload, trg);
    }
};
class Context {
    update;
    api;
    me;
    match;
    constructor(update, api, me){
        this.update = update;
        this.api = api;
        this.me = me;
    }
    get message() {
        return this.update.message;
    }
    get editedMessage() {
        return this.update.edited_message;
    }
    get channelPost() {
        return this.update.channel_post;
    }
    get editedChannelPost() {
        return this.update.edited_channel_post;
    }
    get businessConnection() {
        return this.update.business_connection;
    }
    get businessMessage() {
        return this.update.business_message;
    }
    get editedBusinessMessage() {
        return this.update.edited_business_message;
    }
    get deletedBusinessMessages() {
        return this.update.deleted_business_messages;
    }
    get guestMessage() {
        return this.update.guest_message;
    }
    get stoppedMessageGeneration() {
        return this.update.stopped_message_generation;
    }
    get messageReaction() {
        return this.update.message_reaction;
    }
    get messageReactionCount() {
        return this.update.message_reaction_count;
    }
    get inlineQuery() {
        return this.update.inline_query;
    }
    get chosenInlineResult() {
        return this.update.chosen_inline_result;
    }
    get callbackQuery() {
        return this.update.callback_query;
    }
    get widgetQuery() {
        return this.update.widget_query;
    }
    get sharedWidgetQuery() {
        return this.update.shared_widget_query;
    }
    get shippingQuery() {
        return this.update.shipping_query;
    }
    get preCheckoutQuery() {
        return this.update.pre_checkout_query;
    }
    get poll() {
        return this.update.poll;
    }
    get pollAnswer() {
        return this.update.poll_answer;
    }
    get myChatMember() {
        return this.update.my_chat_member;
    }
    get chatMember() {
        return this.update.chat_member;
    }
    get managedBot() {
        return this.update.managed_bot;
    }
    get chatJoinRequest() {
        return this.update.chat_join_request;
    }
    get chatBoost() {
        return this.update.chat_boost;
    }
    get removedChatBoost() {
        return this.update.removed_chat_boost;
    }
    get purchasedPaidMedia() {
        return this.update.purchased_paid_media;
    }
    get subscription() {
        return this.update.subscription;
    }
    get msg() {
        return this.message ?? this.editedMessage ?? this.channelPost ?? this.editedChannelPost ?? this.businessMessage ?? this.editedBusinessMessage ?? this.guestMessage ?? this.callbackQuery?.message;
    }
    get chat() {
        return (this.msg ?? this.widgetQuery ?? this.deletedBusinessMessages ?? this.stoppedMessageGeneration ?? this.messageReaction ?? this.messageReactionCount ?? this.myChatMember ?? this.chatMember ?? this.chatJoinRequest ?? this.chatBoost ?? this.removedChatBoost)?.chat;
    }
    get senderChat() {
        return this.msg?.sender_chat;
    }
    get from() {
        return (this.businessConnection ?? this.messageReaction ?? this.managedBot ?? (this.chatBoost?.boost ?? this.removedChatBoost)?.source ?? this.subscription)?.user ?? (this.callbackQuery ?? this.widgetQuery ?? this.sharedWidgetQuery ?? this.msg ?? this.inlineQuery ?? this.chosenInlineResult ?? this.shippingQuery ?? this.preCheckoutQuery ?? this.myChatMember ?? this.chatMember ?? this.chatJoinRequest ?? this.purchasedPaidMedia)?.from;
    }
    get msgId() {
        return this.msg?.message_id ?? this.widgetQuery?.message_id ?? this.messageReaction?.message_id ?? this.messageReactionCount?.message_id;
    }
    get chatId() {
        return this.chat?.id ?? this.businessConnection?.user_chat_id;
    }
    get inlineMessageId() {
        return this.callbackQuery?.inline_message_id ?? this.widgetQuery?.inline_message_id ?? this.chosenInlineResult?.inline_message_id;
    }
    get businessConnectionId() {
        return this.msg?.business_connection_id ?? this.businessConnection?.id ?? this.deletedBusinessMessages?.business_connection_id;
    }
    entities(types) {
        const message = this.msg;
        if (message === undefined) return [];
        const text = message.text ?? message.caption;
        if (text === undefined) return [];
        let entities = message.entities ?? message.caption_entities;
        if (entities === undefined) return [];
        if (types !== undefined) {
            const filters = new Set(toArray(types));
            entities = entities.filter((entity)=>filters.has(entity.type));
        }
        return entities.map((entity)=>({
                ...entity,
                text: text.substring(entity.offset, entity.offset + entity.length)
            }));
    }
    reactions() {
        const emoji = [];
        const emojiAdded = [];
        const emojiKept = [];
        const emojiRemoved = [];
        const customEmoji = [];
        const customEmojiAdded = [];
        const customEmojiKept = [];
        const customEmojiRemoved = [];
        let paid = false;
        let paidAdded = false;
        const r = this.messageReaction;
        if (r !== undefined) {
            const { old_reaction, new_reaction } = r;
            for (const reaction of new_reaction){
                if (reaction.type === "emoji") {
                    emoji.push(reaction.emoji);
                } else if (reaction.type === "custom_emoji") {
                    customEmoji.push(reaction.custom_emoji_id);
                } else if (reaction.type === "paid") {
                    paid = paidAdded = true;
                }
            }
            for (const reaction of old_reaction){
                if (reaction.type === "emoji") {
                    emojiRemoved.push(reaction.emoji);
                } else if (reaction.type === "custom_emoji") {
                    customEmojiRemoved.push(reaction.custom_emoji_id);
                } else if (reaction.type === "paid") {
                    paidAdded = false;
                }
            }
            emojiAdded.push(...emoji);
            customEmojiAdded.push(...customEmoji);
            for(let i = 0; i < emojiRemoved.length; i++){
                const len = emojiAdded.length;
                if (len === 0) break;
                const rem = emojiRemoved[i];
                for(let j = 0; j < len; j++){
                    if (rem === emojiAdded[j]) {
                        emojiKept.push(rem);
                        emojiRemoved.splice(i, 1);
                        emojiAdded.splice(j, 1);
                        i--;
                        break;
                    }
                }
            }
            for(let i = 0; i < customEmojiRemoved.length; i++){
                const len = customEmojiAdded.length;
                if (len === 0) break;
                const rem = customEmojiRemoved[i];
                for(let j = 0; j < len; j++){
                    if (rem === customEmojiAdded[j]) {
                        customEmojiKept.push(rem);
                        customEmojiRemoved.splice(i, 1);
                        customEmojiAdded.splice(j, 1);
                        i--;
                        break;
                    }
                }
            }
        }
        return {
            emoji,
            emojiAdded,
            emojiKept,
            emojiRemoved,
            customEmoji,
            customEmojiAdded,
            customEmojiKept,
            customEmojiRemoved,
            paid,
            paidAdded
        };
    }
    static has = checker;
    has(filter) {
        return Context.has.filterQuery(filter)(this);
    }
    hasText(trigger) {
        return Context.has.text(trigger)(this);
    }
    hasCommand(command) {
        return Context.has.command(command)(this);
    }
    hasReaction(reaction) {
        return Context.has.reaction(reaction)(this);
    }
    hasChatType(chatType) {
        return Context.has.chatType(chatType)(this);
    }
    hasCallbackQuery(trigger) {
        return Context.has.callbackQuery(trigger)(this);
    }
    hasWidgetQuery(trigger) {
        return Context.has.widgetQuery(trigger)(this);
    }
    hasSharedWidgetQuery(trigger) {
        return Context.has.sharedWidgetQuery(trigger)(this);
    }
    hasGameQuery(trigger) {
        return Context.has.gameQuery(trigger)(this);
    }
    hasInlineQuery(trigger) {
        return Context.has.inlineQuery(trigger)(this);
    }
    hasChosenInlineResult(trigger) {
        return Context.has.chosenInlineResult(trigger)(this);
    }
    hasPreCheckoutQuery(trigger) {
        return Context.has.preCheckoutQuery(trigger)(this);
    }
    hasShippingQuery(trigger) {
        return Context.has.shippingQuery(trigger)(this);
    }
    reply(text, other, signal) {
        const msg = this.msg;
        const options = {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        };
        const ephemeral = other?.ephemeral_message_parameters;
        const callbackQueryId = ephemeral?.receiver_user_id === undefined ? ephemeral?.callback_query_id : undefined;
        return callbackQueryId !== undefined ? this.api.sendMessageEphemeralForCallback(callbackQueryId, text, options, signal) : this.api.sendMessage(orThrow(this.chatId, "sendMessage"), text, options, signal);
    }
    replyWithRichMessage(rich_message, other, signal) {
        const msg = this.msg;
        const options = {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        };
        const ephemeral = other?.ephemeral_message_parameters;
        const callbackQueryId = ephemeral?.receiver_user_id === undefined ? ephemeral?.callback_query_id : undefined;
        return callbackQueryId !== undefined ? this.api.sendRichMessageEphemeralForCallback(callbackQueryId, rich_message, options, signal) : this.api.sendRichMessage(orThrow(this.chatId, "sendRichMessage"), rich_message, options, signal);
    }
    forwardMessage(chat_id, other, signal) {
        const msg = this.msg;
        return this.api.forwardMessage(chat_id, orThrow(this.chatId, "forwardMessage"), orThrow(this.msgId, "forwardMessage"), {
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        }, signal);
    }
    forwardMessages(chat_id, message_ids, other, signal) {
        const msg = this.msg;
        return this.api.forwardMessages(chat_id, orThrow(this.chatId, "forwardMessages"), message_ids, {
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        }, signal);
    }
    copyMessage(chat_id, other, signal) {
        const msg = this.msg;
        return this.api.copyMessage(chat_id, orThrow(this.chatId, "copyMessage"), orThrow(this.msgId, "copyMessage"), {
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        }, signal);
    }
    copyMessages(chat_id, message_ids, other, signal) {
        const msg = this.msg;
        return this.api.copyMessages(chat_id, orThrow(this.chatId, "copyMessages"), message_ids, {
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        }, signal);
    }
    replyWithPhoto(photo, other, signal) {
        const msg = this.msg;
        const options = {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        };
        const ephemeral = other?.ephemeral_message_parameters;
        const callbackQueryId = ephemeral?.receiver_user_id === undefined ? ephemeral?.callback_query_id : undefined;
        return callbackQueryId !== undefined ? this.api.sendPhotoEphemeralForCallback(callbackQueryId, photo, options, signal) : this.api.sendPhoto(orThrow(this.chatId, "sendPhoto"), photo, options, signal);
    }
    replyWithLivePhoto(live_photo, photo, other, signal) {
        const msg = this.msg;
        const options = {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        };
        const ephemeral = other?.ephemeral_message_parameters;
        const callbackQueryId = ephemeral?.receiver_user_id === undefined ? ephemeral?.callback_query_id : undefined;
        return callbackQueryId !== undefined ? this.api.sendLivePhotoEphemeralForCallback(callbackQueryId, live_photo, photo, options, signal) : this.api.sendLivePhoto(orThrow(this.chatId, "sendLivePhoto"), live_photo, photo, options, signal);
    }
    replyWithAudio(audio, other, signal) {
        const msg = this.msg;
        const options = {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        };
        const ephemeral = other?.ephemeral_message_parameters;
        const callbackQueryId = ephemeral?.receiver_user_id === undefined ? ephemeral?.callback_query_id : undefined;
        return callbackQueryId !== undefined ? this.api.sendAudioEphemeralForCallback(callbackQueryId, audio, options, signal) : this.api.sendAudio(orThrow(this.chatId, "sendAudio"), audio, options, signal);
    }
    replyWithDocument(document1, other, signal) {
        const msg = this.msg;
        const options = {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        };
        const ephemeral = other?.ephemeral_message_parameters;
        const callbackQueryId = ephemeral?.receiver_user_id === undefined ? ephemeral?.callback_query_id : undefined;
        return callbackQueryId !== undefined ? this.api.sendDocumentEphemeralForCallback(callbackQueryId, document1, options, signal) : this.api.sendDocument(orThrow(this.chatId, "sendDocument"), document1, options, signal);
    }
    replyWithVideo(video, other, signal) {
        const msg = this.msg;
        const options = {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        };
        const ephemeral = other?.ephemeral_message_parameters;
        const callbackQueryId = ephemeral?.receiver_user_id === undefined ? ephemeral?.callback_query_id : undefined;
        return callbackQueryId !== undefined ? this.api.sendVideoEphemeralForCallback(callbackQueryId, video, options, signal) : this.api.sendVideo(orThrow(this.chatId, "sendVideo"), video, options, signal);
    }
    replyWithAnimation(animation, other, signal) {
        const msg = this.msg;
        const options = {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        };
        const ephemeral = other?.ephemeral_message_parameters;
        const callbackQueryId = ephemeral?.receiver_user_id === undefined ? ephemeral?.callback_query_id : undefined;
        return callbackQueryId !== undefined ? this.api.sendAnimationEphemeralForCallback(callbackQueryId, animation, options, signal) : this.api.sendAnimation(orThrow(this.chatId, "sendAnimation"), animation, options, signal);
    }
    replyWithVoice(voice, other, signal) {
        const msg = this.msg;
        const options = {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        };
        const ephemeral = other?.ephemeral_message_parameters;
        const callbackQueryId = ephemeral?.receiver_user_id === undefined ? ephemeral?.callback_query_id : undefined;
        return callbackQueryId !== undefined ? this.api.sendVoiceEphemeralForCallback(callbackQueryId, voice, options, signal) : this.api.sendVoice(orThrow(this.chatId, "sendVoice"), voice, options, signal);
    }
    replyWithVideoNote(video_note, other, signal) {
        const msg = this.msg;
        const options = {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        };
        const ephemeral = other?.ephemeral_message_parameters;
        const callbackQueryId = ephemeral?.receiver_user_id === undefined ? ephemeral?.callback_query_id : undefined;
        return callbackQueryId !== undefined ? this.api.sendVideoNoteEphemeralForCallback(callbackQueryId, video_note, options, signal) : this.api.sendVideoNote(orThrow(this.chatId, "sendVideoNote"), video_note, options, signal);
    }
    replyWithWidget(html, other, signal) {
        const msg = this.msg;
        return this.api.sendWidget(orThrow(this.chatId, "sendWidget"), html, {
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            ...other
        }, signal);
    }
    replyWithSharedWidget(widget_id, other, signal) {
        const msg = this.msg;
        return this.api.sendSharedWidget(orThrow(this.chatId, "sendSharedWidget"), widget_id, {
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            ...other
        }, signal);
    }
    sendPaidMedia(...args) {
        return this.replyWithPaidMedia(...args);
    }
    replyWithPaidMedia(star_count, media, other, signal) {
        const msg = this.msg;
        return this.api.sendPaidMedia(orThrow(this.chatId, "sendPaidMedia"), star_count, media, {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: this.msg?.direct_messages_topic?.topic_id,
            ...other
        }, signal);
    }
    replyWithMediaGroup(media, other, signal) {
        const msg = this.msg;
        return this.api.sendMediaGroup(orThrow(this.chatId, "sendMediaGroup"), media, {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        }, signal);
    }
    replyWithLocation(latitude, longitude, other, signal) {
        const msg = this.msg;
        const options = {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        };
        const ephemeral = other?.ephemeral_message_parameters;
        const callbackQueryId = ephemeral?.receiver_user_id === undefined ? ephemeral?.callback_query_id : undefined;
        return callbackQueryId !== undefined ? this.api.sendLocationEphemeralForCallback(callbackQueryId, latitude, longitude, options, signal) : this.api.sendLocation(orThrow(this.chatId, "sendLocation"), latitude, longitude, options, signal);
    }
    editMessageLiveLocation(latitude, longitude, other, signal) {
        const inlineId = this.inlineMessageId;
        return inlineId !== undefined ? this.api.editMessageLiveLocationInline(inlineId, latitude, longitude, {
            business_connection_id: this.businessConnectionId,
            ...other
        }, signal) : this.api.editMessageLiveLocation(orThrow(this.chatId, "editMessageLiveLocation"), orThrow(this.msgId, "editMessageLiveLocation"), latitude, longitude, {
            business_connection_id: this.businessConnectionId,
            ...other
        }, signal);
    }
    stopMessageLiveLocation(other, signal) {
        const inlineId = this.inlineMessageId;
        return inlineId !== undefined ? this.api.stopMessageLiveLocationInline(inlineId, {
            business_connection_id: this.businessConnectionId,
            ...other
        }, signal) : this.api.stopMessageLiveLocation(orThrow(this.chatId, "stopMessageLiveLocation"), orThrow(this.msgId, "stopMessageLiveLocation"), {
            business_connection_id: this.businessConnectionId,
            ...other
        }, signal);
    }
    replyWithVenue(latitude, longitude, title, address, other, signal) {
        const msg = this.msg;
        const options = {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        };
        const ephemeral = other?.ephemeral_message_parameters;
        const callbackQueryId = ephemeral?.receiver_user_id === undefined ? ephemeral?.callback_query_id : undefined;
        return callbackQueryId !== undefined ? this.api.sendVenueEphemeralForCallback(callbackQueryId, latitude, longitude, title, address, options, signal) : this.api.sendVenue(orThrow(this.chatId, "sendVenue"), latitude, longitude, title, address, options, signal);
    }
    replyWithContact(phone_number, first_name, other, signal) {
        const msg = this.msg;
        const options = {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        };
        const ephemeral = other?.ephemeral_message_parameters;
        const callbackQueryId = ephemeral?.receiver_user_id === undefined ? ephemeral?.callback_query_id : undefined;
        return callbackQueryId !== undefined ? this.api.sendContactEphemeralForCallback(callbackQueryId, phone_number, first_name, options, signal) : this.api.sendContact(orThrow(this.chatId, "sendContact"), phone_number, first_name, options, signal);
    }
    replyWithPoll(question, options, other, signal) {
        const msg = this.msg;
        return this.api.sendPoll(orThrow(this.chatId, "sendPoll"), question, options, {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            ...other
        }, signal);
    }
    replyWithChecklist(checklist, other, signal) {
        return this.api.sendChecklist(orThrow(this.businessConnectionId, "sendChecklist"), orThrow(this.chatId, "sendChecklist"), checklist, other, signal);
    }
    editMessageChecklist(checklist, other, signal) {
        const msg = orThrow(this.msg, "editMessageChecklist");
        const target = msg.checklist_tasks_done?.checklist_message ?? msg.checklist_tasks_added?.checklist_message ?? msg;
        return this.api.editMessageChecklist(orThrow(this.businessConnectionId, "editMessageChecklist"), orThrow(target.chat.id, "editMessageChecklist"), orThrow(target.message_id, "editMessageChecklist"), checklist, other, signal);
    }
    replyWithDice(emoji, other, signal) {
        const msg = this.msg;
        return this.api.sendDice(orThrow(this.chatId, "sendDice"), emoji, {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        }, signal);
    }
    replyWithChatAction(action, other, signal) {
        const msg = this.msg;
        return this.api.sendChatAction(orThrow(this.chatId, "sendChatAction"), action, {
            business_connection_id: this.businessConnectionId,
            message_thread_id: msg?.message_thread_id,
            ...other
        }, signal);
    }
    react(reaction, other, signal) {
        return this.api.setMessageReaction(orThrow(this.chatId, "setMessageReaction"), orThrow(this.msgId, "setMessageReaction"), typeof reaction === "string" ? [
            {
                type: "emoji",
                emoji: reaction
            }
        ] : (Array.isArray(reaction) ? reaction : [
            reaction
        ]).map((emoji)=>typeof emoji === "string" ? {
                type: "emoji",
                emoji
            } : emoji), other, signal);
    }
    replyWithDraft(text, other, signal) {
        const msg = this.msg;
        return this.api.sendMessageDraft(orThrow(this.chatId, "sendMessageDraft"), this.update.update_id, text, {
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            ...other
        }, signal);
    }
    replyWithRichMessageDraft(rich_message, other, signal) {
        const msg = this.msg;
        return this.api.sendRichMessageDraft(orThrow(this.chatId, "sendMessageDraft"), this.update.update_id, rich_message, {
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            ...other
        }, signal);
    }
    getUserProfilePhotos(other, signal) {
        return this.api.getUserProfilePhotos(orThrow(this.from, "getUserProfilePhotos").id, other, signal);
    }
    getUserProfileAudios(other, signal) {
        return this.api.getUserProfileAudios(orThrow(this.from, "getUserProfileAudios").id, other, signal);
    }
    setUserEmojiStatus(other, signal) {
        return this.api.setUserEmojiStatus(orThrow(this.from, "setUserEmojiStatus").id, other, signal);
    }
    getUserChatBoosts(chat_id, signal) {
        return this.api.getUserChatBoosts(chat_id ?? orThrow(this.chatId, "getUserChatBoosts"), orThrow(this.from, "getUserChatBoosts").id, signal);
    }
    getUserGifts(other, signal) {
        return this.api.getUserGifts(orThrow(this.from, "getUserGifts").id, other, signal);
    }
    getChatGifts(other, signal) {
        return this.api.getChatGifts(orThrow(this.chatId, "getChatGifts"), other, signal);
    }
    getBusinessConnection(signal) {
        return this.api.getBusinessConnection(orThrow(this.businessConnectionId, "getBusinessConnection"), signal);
    }
    getManagedBotToken(signal) {
        return this.api.getManagedBotToken(orThrow(this.managedBot, "getManagedBotToken").bot.id, signal);
    }
    replaceManagedBotToken(signal) {
        return this.api.replaceManagedBotToken(orThrow(this.managedBot, "getManagedBotToken").bot.id, signal);
    }
    getManagedBotAccessSettings(signal) {
        return this.api.getManagedBotAccessSettings(orThrow(this.managedBot, "getManagedBotAccessSettings").bot.id, signal);
    }
    setManagedBotAccessSettings(is_access_restricted, other, signal) {
        return this.api.setManagedBotAccessSettings(orThrow(this.managedBot, "setManagedBotAccessSettings").bot.id, is_access_restricted, other, signal);
    }
    getFile(signal) {
        const m = orThrow(this.msg, "getFile");
        const file = m.photo !== undefined ? m.photo[m.photo.length - 1] : m.animation ?? m.audio ?? m.document ?? m.video ?? m.video_note ?? m.voice ?? m.sticker;
        return this.api.getFile(orThrow(file, "getFile").file_id, signal);
    }
    kickAuthor(...args) {
        return this.banAuthor(...args);
    }
    banAuthor(other, signal) {
        return this.api.banChatMember(orThrow(this.chatId, "banAuthor"), orThrow(this.from, "banAuthor").id, other, signal);
    }
    kickChatMember(...args) {
        return this.banChatMember(...args);
    }
    banChatMember(user_id, other, signal) {
        return this.api.banChatMember(orThrow(this.chatId, "banChatMember"), user_id, other, signal);
    }
    unbanChatMember(user_id, other, signal) {
        return this.api.unbanChatMember(orThrow(this.chatId, "unbanChatMember"), user_id, other, signal);
    }
    restrictAuthor(permissions, other, signal) {
        return this.api.restrictChatMember(orThrow(this.chatId, "restrictAuthor"), orThrow(this.from, "restrictAuthor").id, permissions, other, signal);
    }
    restrictChatMember(user_id, permissions, other, signal) {
        return this.api.restrictChatMember(orThrow(this.chatId, "restrictChatMember"), user_id, permissions, other, signal);
    }
    promoteAuthor(other, signal) {
        return this.api.promoteChatMember(orThrow(this.chatId, "promoteAuthor"), orThrow(this.from, "promoteAuthor").id, other, signal);
    }
    promoteChatMember(user_id, other, signal) {
        return this.api.promoteChatMember(orThrow(this.chatId, "promoteChatMember"), user_id, other, signal);
    }
    setChatAdministratorAuthorCustomTitle(custom_title, signal) {
        return this.api.setChatAdministratorCustomTitle(orThrow(this.chatId, "setChatAdministratorAuthorCustomTitle"), orThrow(this.from, "setChatAdministratorAuthorCustomTitle").id, custom_title, signal);
    }
    setChatAdministratorCustomTitle(user_id, custom_title, signal) {
        return this.api.setChatAdministratorCustomTitle(orThrow(this.chatId, "setChatAdministratorCustomTitle"), user_id, custom_title, signal);
    }
    setAuthorTag(tag, signal) {
        return this.api.setChatMemberTag(orThrow(this.chatId, "setChatMemberTag"), orThrow(this.from, "setChatMemberTag").id, tag, signal);
    }
    setChatMemberTag(user_id, tag, signal) {
        return this.api.setChatMemberTag(orThrow(this.chatId, "setChatMemberTag"), user_id, tag, signal);
    }
    banChatSenderChat(sender_chat_id, signal) {
        return this.api.banChatSenderChat(orThrow(this.chatId, "banChatSenderChat"), sender_chat_id, signal);
    }
    unbanChatSenderChat(sender_chat_id, signal) {
        return this.api.unbanChatSenderChat(orThrow(this.chatId, "unbanChatSenderChat"), sender_chat_id, signal);
    }
    setChatPermissions(permissions, other, signal) {
        return this.api.setChatPermissions(orThrow(this.chatId, "setChatPermissions"), permissions, other, signal);
    }
    exportChatInviteLink(signal) {
        return this.api.exportChatInviteLink(orThrow(this.chatId, "exportChatInviteLink"), signal);
    }
    createChatInviteLink(other, signal) {
        return this.api.createChatInviteLink(orThrow(this.chatId, "createChatInviteLink"), other, signal);
    }
    editChatInviteLink(invite_link, other, signal) {
        return this.api.editChatInviteLink(orThrow(this.chatId, "editChatInviteLink"), invite_link, other, signal);
    }
    createChatSubscriptionInviteLink(subscription_period, subscription_price, other, signal) {
        return this.api.createChatSubscriptionInviteLink(orThrow(this.chatId, "createChatSubscriptionInviteLink"), subscription_period, subscription_price, other, signal);
    }
    editChatSubscriptionInviteLink(invite_link, other, signal) {
        return this.api.editChatSubscriptionInviteLink(orThrow(this.chatId, "editChatSubscriptionInviteLink"), invite_link, other, signal);
    }
    revokeChatInviteLink(invite_link, signal) {
        return this.api.revokeChatInviteLink(orThrow(this.chatId, "editChatInviteLink"), invite_link, signal);
    }
    approveChatJoinRequest(user_id, signal) {
        return this.api.approveChatJoinRequest(orThrow(this.chatId, "approveChatJoinRequest"), user_id, signal);
    }
    declineChatJoinRequest(user_id, signal) {
        return this.api.declineChatJoinRequest(orThrow(this.chatId, "declineChatJoinRequest"), user_id, signal);
    }
    answerChatJoinRequestQuery(result, signal) {
        return this.api.answerChatJoinRequestQuery(orThrow(this.chatJoinRequest?.query_id, "answerChatJoinRequestQuery"), result, signal);
    }
    replyWithChatJoinRequestWebApp(web_app_url, signal) {
        return this.api.sendChatJoinRequestWebApp(orThrow(this.chatJoinRequest?.query_id, "answerChatJoinRequestQuery"), web_app_url, signal);
    }
    approveSuggestedPost(other, signal) {
        return this.api.approveSuggestedPost(orThrow(this.chatId, "approveSuggestedPost"), orThrow(this.msgId, "approveSuggestedPost"), other, signal);
    }
    declineSuggestedPost(other, signal) {
        return this.api.declineSuggestedPost(orThrow(this.chatId, "declineSuggestedPost"), orThrow(this.msgId, "declineSuggestedPost"), other, signal);
    }
    setChatPhoto(photo, signal) {
        return this.api.setChatPhoto(orThrow(this.chatId, "setChatPhoto"), photo, signal);
    }
    deleteChatPhoto(signal) {
        return this.api.deleteChatPhoto(orThrow(this.chatId, "deleteChatPhoto"), signal);
    }
    setChatTitle(title, signal) {
        return this.api.setChatTitle(orThrow(this.chatId, "setChatTitle"), title, signal);
    }
    setChatDescription(description, signal) {
        return this.api.setChatDescription(orThrow(this.chatId, "setChatDescription"), description, signal);
    }
    pinChatMessage(message_id, other, signal) {
        return this.api.pinChatMessage(orThrow(this.chatId, "pinChatMessage"), message_id, {
            business_connection_id: this.businessConnectionId,
            ...other
        }, signal);
    }
    unpinChatMessage(message_id, other, signal) {
        return this.api.unpinChatMessage(orThrow(this.chatId, "unpinChatMessage"), message_id, {
            business_connection_id: this.businessConnectionId,
            ...other
        }, signal);
    }
    unpinAllChatMessages(signal) {
        return this.api.unpinAllChatMessages(orThrow(this.chatId, "unpinAllChatMessages"), signal);
    }
    leaveChat(signal) {
        return this.api.leaveChat(orThrow(this.chatId, "leaveChat"), signal);
    }
    getChat(signal) {
        return this.api.getChat(orThrow(this.chatId, "getChat"), signal);
    }
    getChatAdministrators(other, signal) {
        return this.api.getChatAdministrators(orThrow(this.chatId, "getChatAdministrators"), other, signal);
    }
    getChatMembersCount(...args) {
        return this.getChatMemberCount(...args);
    }
    getChatMemberCount(signal) {
        return this.api.getChatMemberCount(orThrow(this.chatId, "getChatMemberCount"), signal);
    }
    getAuthor(signal) {
        return this.api.getChatMember(orThrow(this.chatId, "getAuthor"), orThrow(this.from, "getAuthor").id, signal);
    }
    getChatMember(user_id, signal) {
        return this.api.getChatMember(orThrow(this.chatId, "getChatMember"), user_id, signal);
    }
    getUserPersonalChatMessages(limit, signal) {
        return this.api.getUserPersonalChatMessages(orThrow(this.from, "getUserPersonalChatMessages").id, limit, signal);
    }
    setChatStickerSet(sticker_set_name, signal) {
        return this.api.setChatStickerSet(orThrow(this.chatId, "setChatStickerSet"), sticker_set_name, signal);
    }
    deleteChatStickerSet(signal) {
        return this.api.deleteChatStickerSet(orThrow(this.chatId, "deleteChatStickerSet"), signal);
    }
    createForumTopic(name, other, signal) {
        return this.api.createForumTopic(orThrow(this.chatId, "createForumTopic"), name, other, signal);
    }
    editForumTopic(other, signal) {
        const message = orThrow(this.msg, "editForumTopic");
        const thread = orThrow(message.message_thread_id, "editForumTopic");
        return this.api.editForumTopic(message.chat.id, thread, other, signal);
    }
    closeForumTopic(signal) {
        const message = orThrow(this.msg, "closeForumTopic");
        const thread = orThrow(message.message_thread_id, "closeForumTopic");
        return this.api.closeForumTopic(message.chat.id, thread, signal);
    }
    reopenForumTopic(signal) {
        const message = orThrow(this.msg, "reopenForumTopic");
        const thread = orThrow(message.message_thread_id, "reopenForumTopic");
        return this.api.reopenForumTopic(message.chat.id, thread, signal);
    }
    deleteForumTopic(signal) {
        const message = orThrow(this.msg, "deleteForumTopic");
        const thread = orThrow(message.message_thread_id, "deleteForumTopic");
        return this.api.deleteForumTopic(message.chat.id, thread, signal);
    }
    unpinAllForumTopicMessages(signal) {
        const message = orThrow(this.msg, "unpinAllForumTopicMessages");
        const thread = orThrow(message.message_thread_id, "unpinAllForumTopicMessages");
        return this.api.unpinAllForumTopicMessages(message.chat.id, thread, signal);
    }
    editGeneralForumTopic(name, signal) {
        return this.api.editGeneralForumTopic(orThrow(this.chatId, "editGeneralForumTopic"), name, signal);
    }
    closeGeneralForumTopic(signal) {
        return this.api.closeGeneralForumTopic(orThrow(this.chatId, "closeGeneralForumTopic"), signal);
    }
    reopenGeneralForumTopic(signal) {
        return this.api.reopenGeneralForumTopic(orThrow(this.chatId, "reopenGeneralForumTopic"), signal);
    }
    hideGeneralForumTopic(signal) {
        return this.api.hideGeneralForumTopic(orThrow(this.chatId, "hideGeneralForumTopic"), signal);
    }
    unhideGeneralForumTopic(signal) {
        return this.api.unhideGeneralForumTopic(orThrow(this.chatId, "unhideGeneralForumTopic"), signal);
    }
    unpinAllGeneralForumTopicMessages(signal) {
        return this.api.unpinAllGeneralForumTopicMessages(orThrow(this.chatId, "unpinAllGeneralForumTopicMessages"), signal);
    }
    answerCallbackQuery(other, signal) {
        return this.api.answerCallbackQuery(orThrow(this.callbackQuery, "answerCallbackQuery").id, typeof other === "string" ? {
            text: other
        } : other, signal);
    }
    answerWidgetQuery(other, signal) {
        return this.api.answerWidgetQuery(orThrow(this.widgetQuery?.id ?? this.sharedWidgetQuery?.id, "answerWidgetQuery"), other, signal);
    }
    answerGuestQuery(result, signal) {
        return this.api.answerGuestQuery(orThrow(this.guestMessage?.guest_query_id, "answerGuestQuery"), result, signal);
    }
    setChatMenuButton(other, signal) {
        return this.api.setChatMenuButton(other, signal);
    }
    getChatMenuButton(other, signal) {
        return this.api.getChatMenuButton(other, signal);
    }
    setMyDefaultAdministratorRights(other, signal) {
        return this.api.setMyDefaultAdministratorRights(other, signal);
    }
    getMyDefaultAdministratorRights(other, signal) {
        return this.api.getMyDefaultAdministratorRights(other, signal);
    }
    editMessageText(text, other, signal) {
        const inlineId = this.inlineMessageId;
        return inlineId !== undefined ? this.api.editMessageTextInline(inlineId, text, {
            business_connection_id: this.businessConnectionId,
            ...other
        }, signal) : this.api.editMessageText(orThrow(this.chatId, "editMessageText"), orThrow(this.msgId, "editMessageText"), text, {
            business_connection_id: this.businessConnectionId,
            ...other
        }, signal);
    }
    editMessageCaption(other, signal) {
        const inlineId = this.inlineMessageId;
        return inlineId !== undefined ? this.api.editMessageCaptionInline(inlineId, {
            business_connection_id: this.businessConnectionId,
            ...other
        }, signal) : this.api.editMessageCaption(orThrow(this.chatId, "editMessageCaption"), orThrow(this.msgId, "editMessageCaption"), {
            business_connection_id: this.businessConnectionId,
            ...other
        }, signal);
    }
    editMessageMedia(media, other, signal) {
        const inlineId = this.inlineMessageId;
        return inlineId !== undefined ? this.api.editMessageMediaInline(inlineId, media, {
            business_connection_id: this.businessConnectionId,
            ...other
        }, signal) : this.api.editMessageMedia(orThrow(this.chatId, "editMessageMedia"), orThrow(this.msgId, "editMessageMedia"), media, {
            business_connection_id: this.businessConnectionId,
            ...other
        }, signal);
    }
    editMessageWidgetData(other, signal) {
        const inlineId = this.inlineMessageId;
        return inlineId !== undefined ? this.api.editMessageWidgetDataInline(inlineId, other, signal) : this.api.editMessageWidgetData(orThrow(this.chatId, "editMessageWidgetData"), orThrow(this.msgId, "editMessageWidgetData"), other, signal);
    }
    editSharedWidgetData(public_data, other, signal) {
        return this.api.editSharedWidgetData(orThrow(this.widgetQuery?.widget_id ?? this.sharedWidgetQuery?.widget_id ?? this.msg?.widget?.id, "editSharedWidgetData"), public_data, other, signal);
    }
    editMessageReplyMarkup(other, signal) {
        const inlineId = this.inlineMessageId;
        return inlineId !== undefined ? this.api.editMessageReplyMarkupInline(inlineId, {
            business_connection_id: this.businessConnectionId,
            ...other
        }, signal) : this.api.editMessageReplyMarkup(orThrow(this.chatId, "editMessageReplyMarkup"), orThrow(this.msgId, "editMessageReplyMarkup"), {
            business_connection_id: this.businessConnectionId,
            ...other
        }, signal);
    }
    stopPoll(other, signal) {
        return this.api.stopPoll(orThrow(this.chatId, "stopPoll"), orThrow(this.msgId, "stopPoll"), {
            business_connection_id: this.businessConnectionId,
            ...other
        }, signal);
    }
    editEphemeralMessageText(text_or_rich_message, other, signal) {
        const msg = orThrow(this.msg, "editEphemeralMessageText");
        return this.api.editEphemeralMessageText(msg.chat.id, orThrow(msg.receiver_user, "editEphemeralMessageText").id, orThrow(msg.ephemeral_message_id, "editEphemeralMessageText"), text_or_rich_message, other, signal);
    }
    editEphemeralMessageMedia(media, other, signal) {
        const msg = orThrow(this.msg, "editEphemeralMessageMedia");
        return this.api.editEphemeralMessageMedia(msg.chat.id, orThrow(msg.receiver_user, "editEphemeralMessageMedia").id, orThrow(msg.ephemeral_message_id, "editEphemeralMessageMedia"), media, other, signal);
    }
    editEphemeralMessageCaption(caption, other, signal) {
        const msg = orThrow(this.msg, "editEphemeralMessageCaption");
        return this.api.editEphemeralMessageCaption(msg.chat.id, orThrow(msg.receiver_user, "editEphemeralMessageCaption").id, orThrow(msg.ephemeral_message_id, "editEphemeralMessageCaption"), caption, other, signal);
    }
    editEphemeralMessageReplyMarkup(other, signal) {
        const msg = orThrow(this.msg, "editEphemeralMessageReplyMarkup");
        return this.api.editEphemeralMessageReplyMarkup(msg.chat.id, orThrow(msg.receiver_user, "editEphemeralMessageReplyMarkup").id, orThrow(msg.ephemeral_message_id, "editEphemeralMessageReplyMarkup"), other, signal);
    }
    deleteMessage(signal) {
        return this.api.deleteMessage(orThrow(this.chatId, "deleteMessage"), orThrow(this.msgId, "deleteMessage"), signal);
    }
    deleteMessages(message_ids, signal) {
        return this.api.deleteMessages(orThrow(this.chatId, "deleteMessages"), message_ids, signal);
    }
    deleteEphemeralMessage(signal) {
        const msg = orThrow(this.msg, "deleteEphemeralMessage");
        return this.api.deleteEphemeralMessage(msg.chat.id, orThrow(msg.receiver_user, "deleteEphemeralMessage").id, orThrow(msg.ephemeral_message_id, "deleteEphemeralMessage"), signal);
    }
    deleteMessageReaction(other, signal) {
        const reaction = orThrow(this.messageReaction, "deleteMessageReaction");
        if (reaction.user !== undefined) {
            return this.deleteMessageReactionUser(reaction.user.id, other, signal);
        } else if (reaction.actor_chat !== undefined) {
            return this.deleteMessageReactionChat(reaction.actor_chat.id, other, signal);
        } else {
            throw new Error("Missing information from message_reaction update for API call to deleteMessageReaction");
        }
    }
    deleteMessageReactionUser(user_id, other, signal) {
        return this.api.deleteMessageReactionUser(orThrow(this.chatId, "deleteMessageReactionUser"), orThrow(this.msgId, "deleteMessageReactionUser"), user_id, other, signal);
    }
    deleteMessageReactionChat(actor_chat_id, other, signal) {
        return this.api.deleteMessageReactionChat(orThrow(this.chatId, "deleteMessageReactionChat"), orThrow(this.msgId, "deleteMessageReactionChat"), actor_chat_id, other, signal);
    }
    deleteAllMessageReactions(other, signal) {
        const chatId = orThrow(this.chatId, "deleteAllMessageReactions");
        const actor = this.messageReaction?.actor_chat ?? this.senderChat ?? this.pollAnswer?.voter_chat;
        if (actor !== undefined) {
            return this.api.deleteAllMessageReactionsChat(chatId, actor.id, other, signal);
        }
        const userId = orThrow(this.from, "deleteAllMessageReactions").id;
        return this.api.deleteAllMessageReactionsUser(chatId, userId, other, signal);
    }
    deleteAllMessageReactionsUser(user_id, other, signal) {
        return this.api.deleteAllMessageReactionsUser(orThrow(this.chatId, "deleteAllMessageReactionsUser"), user_id, other, signal);
    }
    deleteAllMessageReactionsChat(actor_chat_id, other, signal) {
        return this.api.deleteAllMessageReactionsChat(orThrow(this.chatId, "deleteAllMessageReactionsChat"), actor_chat_id, other, signal);
    }
    deleteBusinessMessages(message_ids, signal) {
        return this.api.deleteBusinessMessages(orThrow(this.businessConnectionId, "deleteBusinessMessages"), message_ids, signal);
    }
    setBusinessAccountName(first_name, other, signal) {
        return this.api.setBusinessAccountName(orThrow(this.businessConnectionId, "setBusinessAccountName"), first_name, other, signal);
    }
    setBusinessAccountUsername(username, signal) {
        return this.api.setBusinessAccountUsername(orThrow(this.businessConnectionId, "setBusinessAccountUsername"), username, signal);
    }
    setBusinessAccountBio(bio, signal) {
        return this.api.setBusinessAccountBio(orThrow(this.businessConnectionId, "setBusinessAccountBio"), bio, signal);
    }
    setBusinessAccountProfilePhoto(photo, other, signal) {
        return this.api.setBusinessAccountProfilePhoto(orThrow(this.businessConnectionId, "setBusinessAccountProfilePhoto"), photo, other, signal);
    }
    removeBusinessAccountProfilePhoto(other, signal) {
        return this.api.removeBusinessAccountProfilePhoto(orThrow(this.businessConnectionId, "removeBusinessAccountProfilePhoto"), other, signal);
    }
    setBusinessAccountGiftSettings(show_gift_button, accepted_gift_types, signal) {
        return this.api.setBusinessAccountGiftSettings(orThrow(this.businessConnectionId, "setBusinessAccountGiftSettings"), show_gift_button, accepted_gift_types, signal);
    }
    getBusinessAccountStarBalance(signal) {
        return this.api.getBusinessAccountStarBalance(orThrow(this.businessConnectionId, "getBusinessAccountStarBalance"), signal);
    }
    transferBusinessAccountStars(star_count, signal) {
        return this.api.transferBusinessAccountStars(orThrow(this.businessConnectionId, "transferBusinessAccountStars"), star_count, signal);
    }
    getBusinessAccountGifts(other, signal) {
        return this.api.getBusinessAccountGifts(orThrow(this.businessConnectionId, "getBusinessAccountGifts"), other, signal);
    }
    convertGiftToStars(owned_gift_id, signal) {
        return this.api.convertGiftToStars(orThrow(this.businessConnectionId, "convertGiftToStars"), owned_gift_id, signal);
    }
    upgradeGift(owned_gift_id, other, signal) {
        return this.api.upgradeGift(orThrow(this.businessConnectionId, "upgradeGift"), owned_gift_id, other, signal);
    }
    transferGift(owned_gift_id, new_owner_chat_id, star_count, signal) {
        return this.api.transferGift(orThrow(this.businessConnectionId, "transferGift"), owned_gift_id, new_owner_chat_id, star_count, signal);
    }
    deleteBusinessAccountGift(owned_gift_id, signal) {
        return this.api.deleteBusinessAccountGift(orThrow(this.businessConnectionId, "deleteBusinessAccountGift"), owned_gift_id, signal);
    }
    postStory(content, active_period, other, signal) {
        return this.api.postStory(orThrow(this.businessConnectionId, "postStory"), content, active_period, other, signal);
    }
    repostStory(active_period, other, signal) {
        const story = orThrow(this.msg?.story, "repostStory");
        return this.api.repostStory(orThrow(this.businessConnectionId, "repostStory"), story.chat.id, story.id, active_period, other, signal);
    }
    editStory(story_id, content, other, signal) {
        return this.api.editStory(orThrow(this.businessConnectionId, "editStory"), story_id, content, other, signal);
    }
    deleteStory(story_id, signal) {
        return this.api.deleteStory(orThrow(this.businessConnectionId, "deleteStory"), story_id, signal);
    }
    replyWithSticker(sticker, other, signal) {
        const msg = this.msg;
        const options = {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        };
        const ephemeral = other?.ephemeral_message_parameters;
        const callbackQueryId = ephemeral?.receiver_user_id === undefined ? ephemeral?.callback_query_id : undefined;
        return callbackQueryId !== undefined ? this.api.sendStickerEphemeralForCallback(callbackQueryId, sticker, options, signal) : this.api.sendSticker(orThrow(this.chatId, "sendSticker"), sticker, options, signal);
    }
    getCustomEmojiStickers(signal) {
        return this.api.getCustomEmojiStickers((this.msg?.entities ?? []).filter((e)=>e.type === "custom_emoji").map((e)=>e.custom_emoji_id), signal);
    }
    replyWithGift(gift_id, other, signal) {
        return this.api.sendGift(orThrow(this.from, "sendGift").id, gift_id, other, signal);
    }
    giftPremiumSubscription(month_count, star_count, other, signal) {
        return this.api.giftPremiumSubscription(orThrow(this.from, "giftPremiumSubscription").id, month_count, star_count, other, signal);
    }
    replyWithGiftToChannel(gift_id, other, signal) {
        return this.api.sendGiftToChannel(orThrow(this.chat, "sendGift").id, gift_id, other, signal);
    }
    answerInlineQuery(results, other, signal) {
        return this.api.answerInlineQuery(orThrow(this.inlineQuery, "answerInlineQuery").id, results, other, signal);
    }
    savePreparedInlineMessage(result, other, signal) {
        return this.api.savePreparedInlineMessage(orThrow(this.from, "savePreparedInlineMessage").id, result, other, signal);
    }
    savePreparedKeyboardButton(button, signal) {
        return this.api.savePreparedKeyboardButton(orThrow(this.from, "savePreparedKeyboardButton").id, button, signal);
    }
    replyWithInvoice(title, description, payload, currency, prices, other, signal) {
        const msg = this.msg;
        return this.api.sendInvoice(orThrow(this.chatId, "sendInvoice"), title, description, payload, currency, prices, {
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            direct_messages_topic_id: msg?.direct_messages_topic?.topic_id,
            ...other
        }, signal);
    }
    answerShippingQuery(ok, other, signal) {
        return this.api.answerShippingQuery(orThrow(this.shippingQuery, "answerShippingQuery").id, ok, other, signal);
    }
    answerPreCheckoutQuery(ok, other, signal) {
        return this.api.answerPreCheckoutQuery(orThrow(this.preCheckoutQuery, "answerPreCheckoutQuery").id, ok, typeof other === "string" ? {
            error_message: other
        } : other, signal);
    }
    refundStarPayment(signal) {
        return this.api.refundStarPayment(orThrow(this.from, "refundStarPayment").id, orThrow(this.msg?.successful_payment, "refundStarPayment").telegram_payment_charge_id, signal);
    }
    editUserStarSubscription(telegram_payment_charge_id, is_canceled, signal) {
        return this.api.editUserStarSubscription(orThrow(this.from, "editUserStarSubscription").id, telegram_payment_charge_id, is_canceled, signal);
    }
    verifyUser(other, signal) {
        return this.api.verifyUser(orThrow(this.from, "verifyUser").id, other, signal);
    }
    verifyChat(other, signal) {
        return this.api.verifyChat(orThrow(this.chatId, "verifyChat"), other, signal);
    }
    removeUserVerification(signal) {
        return this.api.removeUserVerification(orThrow(this.from, "removeUserVerification").id, signal);
    }
    removeChatVerification(signal) {
        return this.api.removeChatVerification(orThrow(this.chatId, "removeChatVerification"), signal);
    }
    readBusinessMessage(signal) {
        return this.api.readBusinessMessage(orThrow(this.businessConnectionId, "readBusinessMessage"), orThrow(this.chatId, "readBusinessMessage"), orThrow(this.msgId, "readBusinessMessage"), signal);
    }
    setPassportDataErrors(errors, signal) {
        return this.api.setPassportDataErrors(orThrow(this.from, "setPassportDataErrors").id, errors, signal);
    }
    replyWithGame(game_short_name, other, signal) {
        const msg = this.msg;
        return this.api.sendGame(orThrow(this.chatId, "sendGame"), game_short_name, {
            business_connection_id: this.businessConnectionId,
            ...msg?.is_topic_message ? {
                message_thread_id: msg.message_thread_id
            } : {},
            ...other
        }, signal);
    }
}
function orThrow(value, method) {
    if (value === undefined) {
        throw new Error(`Missing information for API call to ${method}`);
    }
    return value;
}
function triggerFn(trigger) {
    return toArray(trigger).map((t)=>typeof t === "string" ? (txt)=>txt === t ? t : null : (txt)=>txt.match(t));
}
function match(ctx, content, triggers) {
    for (const t of triggers){
        const res = t(content);
        if (res) {
            ctx.match = res;
            return true;
        }
    }
    return false;
}
function toArray(e) {
    return Array.isArray(e) ? e : [
        e
    ];
}
class BotError extends Error {
    error;
    ctx;
    constructor(error, ctx){
        super(generateBotErrorMessage(error));
        this.error = error;
        this.ctx = ctx;
        this.name = "BotError";
        if (error instanceof Error) this.stack = error.stack;
    }
}
function generateBotErrorMessage(error) {
    let msg;
    if (error instanceof Error) {
        msg = `${error.name} in middleware: ${error.message}`;
    } else {
        const type = typeof error;
        msg = `Non-error value of type ${type} thrown in middleware`;
        switch(type){
            case "bigint":
            case "boolean":
            case "number":
            case "symbol":
                msg += `: ${error}`;
                break;
            case "string":
                msg += `: ${String(error).substring(0, 50)}`;
                break;
            default:
                msg += "!";
                break;
        }
    }
    return msg;
}
function flatten(mw) {
    return typeof mw === "function" ? mw : (ctx, next)=>mw.middleware()(ctx, next);
}
function concat1(first, andThen) {
    return async (ctx, next)=>{
        let nextCalled = false;
        await first(ctx, async ()=>{
            if (nextCalled) throw new Error("`next` already called before!");
            else nextCalled = true;
            await andThen(ctx, next);
        });
    };
}
function pass(_ctx, next) {
    return next();
}
const leaf1 = ()=>Promise.resolve();
async function run(middleware, ctx) {
    await middleware(ctx, leaf1);
}
class Composer {
    handler;
    constructor(...middleware){
        this.handler = middleware.length === 0 ? pass : middleware.map(flatten).reduce(concat1);
    }
    middleware() {
        return this.handler;
    }
    use(...middleware) {
        const composer = new Composer(...middleware);
        this.handler = concat1(this.handler, flatten(composer));
        return composer;
    }
    on(filter, ...middleware) {
        return this.filter(Context.has.filterQuery(filter), ...middleware);
    }
    hears(trigger, ...middleware) {
        return this.filter(Context.has.text(trigger), ...middleware);
    }
    command(command, ...middleware) {
        return this.filter(Context.has.command(command), ...middleware);
    }
    reaction(reaction, ...middleware) {
        return this.filter(Context.has.reaction(reaction), ...middleware);
    }
    chatType(chatType, ...middleware) {
        return this.filter(Context.has.chatType(chatType), ...middleware);
    }
    callbackQuery(trigger, ...middleware) {
        return this.filter(Context.has.callbackQuery(trigger), ...middleware);
    }
    widgetQuery(trigger, ...middleware) {
        return this.filter(Context.has.widgetQuery(trigger), ...middleware);
    }
    sharedWidgetQuery(trigger, ...middleware) {
        return this.filter(Context.has.sharedWidgetQuery(trigger), ...middleware);
    }
    gameQuery(trigger, ...middleware) {
        return this.filter(Context.has.gameQuery(trigger), ...middleware);
    }
    inlineQuery(trigger, ...middleware) {
        return this.filter(Context.has.inlineQuery(trigger), ...middleware);
    }
    chosenInlineResult(resultId, ...middleware) {
        return this.filter(Context.has.chosenInlineResult(resultId), ...middleware);
    }
    preCheckoutQuery(trigger, ...middleware) {
        return this.filter(Context.has.preCheckoutQuery(trigger), ...middleware);
    }
    shippingQuery(trigger, ...middleware) {
        return this.filter(Context.has.shippingQuery(trigger), ...middleware);
    }
    filter(predicate, ...middleware) {
        const composer = new Composer(...middleware);
        this.branch(predicate, composer, pass);
        return composer;
    }
    drop(predicate, ...middleware) {
        return this.filter(async (ctx)=>!await predicate(ctx), ...middleware);
    }
    fork(...middleware) {
        const composer = new Composer(...middleware);
        const fork = flatten(composer);
        this.use((ctx, next)=>Promise.all([
                next(),
                run(fork, ctx)
            ]));
        return composer;
    }
    lazy(middlewareFactory) {
        return this.use(async (ctx, next)=>{
            const middleware = await middlewareFactory(ctx);
            const arr = Array.isArray(middleware) ? middleware : [
                middleware
            ];
            await flatten(new Composer(...arr))(ctx, next);
        });
    }
    route(router, routeHandlers, fallback = pass) {
        return this.lazy(async (ctx)=>{
            const route = await router(ctx);
            return (route === undefined || !routeHandlers[route] ? fallback : routeHandlers[route]) ?? [];
        });
    }
    branch(predicate, trueMiddleware, falseMiddleware) {
        return this.lazy(async (ctx)=>await predicate(ctx) ? trueMiddleware : falseMiddleware);
    }
    errorBoundary(errorHandler, ...middleware) {
        const composer = new Composer(...middleware);
        const bound = flatten(composer);
        this.use(async (ctx, next)=>{
            let nextCalled = false;
            const cont = ()=>(nextCalled = true, Promise.resolve());
            try {
                await bound(ctx, cont);
            } catch (err) {
                nextCalled = false;
                await errorHandler(new BotError(err, ctx), cont);
            }
            if (nextCalled) await next();
        });
        return composer;
    }
}
var s = 1e3;
var m = s * 60;
var h = m * 60;
var d = h * 24;
var w = d * 7;
var y = d * 365.25;
var ms = function(val, options) {
    options = options || {};
    var type = typeof val;
    if (type === "string" && val.length > 0) {
        return parse1(val);
    } else if (type === "number" && isFinite(val)) {
        return options.long ? fmtLong(val) : fmtShort(val);
    }
    throw new Error("val is not a non-empty string or a valid number. val=" + JSON.stringify(val));
};
function parse1(str) {
    str = String(str);
    if (str.length > 100) {
        return;
    }
    var match = /^(-?(?:\d+)?\.?\d+) *(milliseconds?|msecs?|ms|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w|years?|yrs?|y)?$/i.exec(str);
    if (!match) {
        return;
    }
    var n = parseFloat(match[1]);
    var type = (match[2] || "ms").toLowerCase();
    switch(type){
        case "years":
        case "year":
        case "yrs":
        case "yr":
        case "y":
            return n * y;
        case "weeks":
        case "week":
        case "w":
            return n * w;
        case "days":
        case "day":
        case "d":
            return n * d;
        case "hours":
        case "hour":
        case "hrs":
        case "hr":
        case "h":
            return n * h;
        case "minutes":
        case "minute":
        case "mins":
        case "min":
        case "m":
            return n * m;
        case "seconds":
        case "second":
        case "secs":
        case "sec":
        case "s":
            return n * s;
        case "milliseconds":
        case "millisecond":
        case "msecs":
        case "msec":
        case "ms":
            return n;
        default:
            return void 0;
    }
}
function fmtShort(ms2) {
    var msAbs = Math.abs(ms2);
    if (msAbs >= d) {
        return Math.round(ms2 / d) + "d";
    }
    if (msAbs >= h) {
        return Math.round(ms2 / h) + "h";
    }
    if (msAbs >= m) {
        return Math.round(ms2 / m) + "m";
    }
    if (msAbs >= s) {
        return Math.round(ms2 / s) + "s";
    }
    return ms2 + "ms";
}
function fmtLong(ms2) {
    var msAbs = Math.abs(ms2);
    if (msAbs >= d) {
        return plural(ms2, msAbs, d, "day");
    }
    if (msAbs >= h) {
        return plural(ms2, msAbs, h, "hour");
    }
    if (msAbs >= m) {
        return plural(ms2, msAbs, m, "minute");
    }
    if (msAbs >= s) {
        return plural(ms2, msAbs, s, "second");
    }
    return ms2 + " ms";
}
function plural(ms2, msAbs, n, name) {
    var isPlural = msAbs >= n * 1.5;
    return Math.round(ms2 / n) + " " + name + (isPlural ? "s" : "");
}
function defaultSetTimout() {
    throw new Error("setTimeout has not been defined");
}
function defaultClearTimeout() {
    throw new Error("clearTimeout has not been defined");
}
var cachedSetTimeout = defaultSetTimout;
var cachedClearTimeout = defaultClearTimeout;
var globalContext;
if (typeof window !== "undefined") {
    globalContext = window;
} else if (typeof self !== "undefined") {
    globalContext = self;
} else {
    globalContext = {};
}
if (typeof globalContext.setTimeout === "function") {
    cachedSetTimeout = setTimeout;
}
if (typeof globalContext.clearTimeout === "function") {
    cachedClearTimeout = clearTimeout;
}
function runTimeout(fun) {
    if (cachedSetTimeout === setTimeout) {
        return setTimeout(fun, 0);
    }
    if ((cachedSetTimeout === defaultSetTimout || !cachedSetTimeout) && setTimeout) {
        cachedSetTimeout = setTimeout;
        return setTimeout(fun, 0);
    }
    try {
        return cachedSetTimeout(fun, 0);
    } catch (e) {
        try {
            return cachedSetTimeout.call(null, fun, 0);
        } catch (e2) {
            return cachedSetTimeout.call(this, fun, 0);
        }
    }
}
function runClearTimeout(marker) {
    if (cachedClearTimeout === clearTimeout) {
        return clearTimeout(marker);
    }
    if ((cachedClearTimeout === defaultClearTimeout || !cachedClearTimeout) && clearTimeout) {
        cachedClearTimeout = clearTimeout;
        return clearTimeout(marker);
    }
    try {
        return cachedClearTimeout(marker);
    } catch (e) {
        try {
            return cachedClearTimeout.call(null, marker);
        } catch (e2) {
            return cachedClearTimeout.call(this, marker);
        }
    }
}
var queue = [];
var draining = false;
var currentQueue;
var queueIndex = -1;
function cleanUpNextTick() {
    if (!draining || !currentQueue) {
        return;
    }
    draining = false;
    if (currentQueue.length) {
        queue = currentQueue.concat(queue);
    } else {
        queueIndex = -1;
    }
    if (queue.length) {
        drainQueue();
    }
}
function drainQueue() {
    if (draining) {
        return;
    }
    var timeout = runTimeout(cleanUpNextTick);
    draining = true;
    var len = queue.length;
    while(len){
        currentQueue = queue;
        queue = [];
        while(++queueIndex < len){
            if (currentQueue) {
                currentQueue[queueIndex].run();
            }
        }
        queueIndex = -1;
        len = queue.length;
    }
    currentQueue = null;
    draining = false;
    runClearTimeout(timeout);
}
function nextTick(fun) {
    var args = new Array(arguments.length - 1);
    if (arguments.length > 1) {
        for(var i = 1; i < arguments.length; i++){
            args[i - 1] = arguments[i];
        }
    }
    queue.push(new Item(fun, args));
    if (queue.length === 1 && !draining) {
        runTimeout(drainQueue);
    }
}
function Item(fun, array) {
    this.fun = fun;
    this.array = array;
}
Item.prototype.run = function() {
    this.fun.apply(null, this.array);
};
var title = "browser";
var platform = "browser";
var browser = true;
var argv = [];
var version = "";
var versions = {};
var release = {};
var config = {};
function noop() {}
var on = noop;
var addListener = noop;
var once = noop;
var off = noop;
var removeListener = noop;
var removeAllListeners = noop;
var emit = noop;
function binding(name) {
    throw new Error("process.binding is not supported");
}
function cwd() {
    return "/";
}
function chdir(dir) {
    throw new Error("process.chdir is not supported");
}
function umask() {
    return 0;
}
var performance = globalContext.performance || {};
var performanceNow = performance.now || performance.mozNow || performance.msNow || performance.oNow || performance.webkitNow || function() {
    return new Date().getTime();
};
function hrtime(previousTimestamp) {
    var clocktime = performanceNow.call(performance) * 1e-3;
    var seconds = Math.floor(clocktime);
    var nanoseconds = Math.floor(clocktime % 1 * 1e9);
    if (previousTimestamp) {
        seconds = seconds - previousTimestamp[0];
        nanoseconds = nanoseconds - previousTimestamp[1];
        if (nanoseconds < 0) {
            seconds--;
            nanoseconds += 1e9;
        }
    }
    return [
        seconds,
        nanoseconds
    ];
}
var startTime = new Date();
function uptime() {
    var currentTime = new Date();
    var dif = currentTime - startTime;
    return dif / 1e3;
}
var process = {
    nextTick,
    title,
    browser,
    env: {
        NODE_ENV: "production"
    },
    argv,
    version,
    versions,
    on,
    addListener,
    once,
    off,
    removeListener,
    removeAllListeners,
    emit,
    binding,
    cwd,
    chdir,
    umask,
    hrtime,
    platform,
    release,
    config,
    uptime
};
function createCommonjsModule(fn, basedir, module) {
    return module = {
        path: basedir,
        exports: {},
        require: function(path, base) {
            return commonjsRequire(path, base === void 0 || base === null ? module.path : base);
        }
    }, fn(module, module.exports), module.exports;
}
function commonjsRequire() {
    throw new Error("Dynamic requires are not currently supported by @rollup/plugin-commonjs");
}
function setup(env) {
    createDebug.debug = createDebug;
    createDebug.default = createDebug;
    createDebug.coerce = coerce;
    createDebug.disable = disable;
    createDebug.enable = enable;
    createDebug.enabled = enabled;
    createDebug.humanize = ms;
    createDebug.destroy = destroy2;
    Object.keys(env).forEach((key)=>{
        createDebug[key] = env[key];
    });
    createDebug.names = [];
    createDebug.skips = [];
    createDebug.formatters = {};
    function selectColor(namespace) {
        let hash = 0;
        for(let i = 0; i < namespace.length; i++){
            hash = (hash << 5) - hash + namespace.charCodeAt(i);
            hash |= 0;
        }
        return createDebug.colors[Math.abs(hash) % createDebug.colors.length];
    }
    createDebug.selectColor = selectColor;
    function createDebug(namespace) {
        let prevTime;
        let enableOverride = null;
        let namespacesCache;
        let enabledCache;
        function debug(...args) {
            if (!debug.enabled) {
                return;
            }
            const self2 = debug;
            const curr = Number(new Date());
            const ms2 = curr - (prevTime || curr);
            self2.diff = ms2;
            self2.prev = prevTime;
            self2.curr = curr;
            prevTime = curr;
            args[0] = createDebug.coerce(args[0]);
            if (typeof args[0] !== "string") {
                args.unshift("%O");
            }
            let index = 0;
            args[0] = args[0].replace(/%([a-zA-Z%])/g, (match, format)=>{
                if (match === "%%") {
                    return "%";
                }
                index++;
                const formatter = createDebug.formatters[format];
                if (typeof formatter === "function") {
                    const val = args[index];
                    match = formatter.call(self2, val);
                    args.splice(index, 1);
                    index--;
                }
                return match;
            });
            createDebug.formatArgs.call(self2, args);
            const logFn = self2.log || createDebug.log;
            logFn.apply(self2, args);
        }
        debug.namespace = namespace;
        debug.useColors = createDebug.useColors();
        debug.color = createDebug.selectColor(namespace);
        debug.extend = extend;
        debug.destroy = createDebug.destroy;
        Object.defineProperty(debug, "enabled", {
            enumerable: true,
            configurable: false,
            get: ()=>{
                if (enableOverride !== null) {
                    return enableOverride;
                }
                if (namespacesCache !== createDebug.namespaces) {
                    namespacesCache = createDebug.namespaces;
                    enabledCache = createDebug.enabled(namespace);
                }
                return enabledCache;
            },
            set: (v)=>{
                enableOverride = v;
            }
        });
        if (typeof createDebug.init === "function") {
            createDebug.init(debug);
        }
        return debug;
    }
    function extend(namespace, delimiter) {
        const newDebug = createDebug(this.namespace + (typeof delimiter === "undefined" ? ":" : delimiter) + namespace);
        newDebug.log = this.log;
        return newDebug;
    }
    function enable(namespaces) {
        createDebug.save(namespaces);
        createDebug.namespaces = namespaces;
        createDebug.names = [];
        createDebug.skips = [];
        const split = (typeof namespaces === "string" ? namespaces : "").trim().replace(/\s+/g, ",").split(",").filter(Boolean);
        for (const ns of split){
            if (ns[0] === "-") {
                createDebug.skips.push(ns.slice(1));
            } else {
                createDebug.names.push(ns);
            }
        }
    }
    function matchesTemplate(search, template) {
        let searchIndex = 0;
        let templateIndex = 0;
        let starIndex = -1;
        let matchIndex = 0;
        while(searchIndex < search.length){
            if (templateIndex < template.length && (template[templateIndex] === search[searchIndex] || template[templateIndex] === "*")) {
                if (template[templateIndex] === "*") {
                    starIndex = templateIndex;
                    matchIndex = searchIndex;
                    templateIndex++;
                } else {
                    searchIndex++;
                    templateIndex++;
                }
            } else if (starIndex !== -1) {
                templateIndex = starIndex + 1;
                matchIndex++;
                searchIndex = matchIndex;
            } else {
                return false;
            }
        }
        while(templateIndex < template.length && template[templateIndex] === "*"){
            templateIndex++;
        }
        return templateIndex === template.length;
    }
    function disable() {
        const namespaces = [
            ...createDebug.names,
            ...createDebug.skips.map((namespace)=>"-" + namespace)
        ].join(",");
        createDebug.enable("");
        return namespaces;
    }
    function enabled(name) {
        for (const skip of createDebug.skips){
            if (matchesTemplate(name, skip)) {
                return false;
            }
        }
        for (const ns of createDebug.names){
            if (matchesTemplate(name, ns)) {
                return true;
            }
        }
        return false;
    }
    function coerce(val) {
        if (val instanceof Error) {
            return val.stack || val.message;
        }
        return val;
    }
    function destroy2() {
        console.warn("Instance method `debug.destroy()` is deprecated and no longer does anything. It will be removed in the next major version of `debug`.");
    }
    createDebug.enable(createDebug.load());
    return createDebug;
}
var common = setup;
var browser$1 = createCommonjsModule(function(module, exports) {
    exports.formatArgs = formatArgs2;
    exports.save = save2;
    exports.load = load2;
    exports.useColors = useColors2;
    exports.storage = localstorage();
    exports.destroy = (()=>{
        let warned = false;
        return ()=>{
            if (!warned) {
                warned = true;
                console.warn("Instance method `debug.destroy()` is deprecated and no longer does anything. It will be removed in the next major version of `debug`.");
            }
        };
    })();
    exports.colors = [
        "#0000CC",
        "#0000FF",
        "#0033CC",
        "#0033FF",
        "#0066CC",
        "#0066FF",
        "#0099CC",
        "#0099FF",
        "#00CC00",
        "#00CC33",
        "#00CC66",
        "#00CC99",
        "#00CCCC",
        "#00CCFF",
        "#3300CC",
        "#3300FF",
        "#3333CC",
        "#3333FF",
        "#3366CC",
        "#3366FF",
        "#3399CC",
        "#3399FF",
        "#33CC00",
        "#33CC33",
        "#33CC66",
        "#33CC99",
        "#33CCCC",
        "#33CCFF",
        "#6600CC",
        "#6600FF",
        "#6633CC",
        "#6633FF",
        "#66CC00",
        "#66CC33",
        "#9900CC",
        "#9900FF",
        "#9933CC",
        "#9933FF",
        "#99CC00",
        "#99CC33",
        "#CC0000",
        "#CC0033",
        "#CC0066",
        "#CC0099",
        "#CC00CC",
        "#CC00FF",
        "#CC3300",
        "#CC3333",
        "#CC3366",
        "#CC3399",
        "#CC33CC",
        "#CC33FF",
        "#CC6600",
        "#CC6633",
        "#CC9900",
        "#CC9933",
        "#CCCC00",
        "#CCCC33",
        "#FF0000",
        "#FF0033",
        "#FF0066",
        "#FF0099",
        "#FF00CC",
        "#FF00FF",
        "#FF3300",
        "#FF3333",
        "#FF3366",
        "#FF3399",
        "#FF33CC",
        "#FF33FF",
        "#FF6600",
        "#FF6633",
        "#FF9900",
        "#FF9933",
        "#FFCC00",
        "#FFCC33"
    ];
    function useColors2() {
        if (typeof window !== "undefined" && window.process && (window.process.type === "renderer" || window.process.__nwjs)) {
            return true;
        }
        if (typeof navigator !== "undefined" && navigator.userAgent && navigator.userAgent.toLowerCase().match(/(edge|trident)\/(\d+)/)) {
            return false;
        }
        let m;
        return typeof document !== "undefined" && document.documentElement && document.documentElement.style && document.documentElement.style.WebkitAppearance || typeof window !== "undefined" && window.console && (window.console.firebug || window.console.exception && window.console.table) || typeof navigator !== "undefined" && navigator.userAgent && (m = navigator.userAgent.toLowerCase().match(/firefox\/(\d+)/)) && parseInt(m[1], 10) >= 31 || typeof navigator !== "undefined" && navigator.userAgent && navigator.userAgent.toLowerCase().match(/applewebkit\/(\d+)/);
    }
    function formatArgs2(args) {
        args[0] = (this.useColors ? "%c" : "") + this.namespace + (this.useColors ? " %c" : " ") + args[0] + (this.useColors ? "%c " : " ") + "+" + module.exports.humanize(this.diff);
        if (!this.useColors) {
            return;
        }
        const c = "color: " + this.color;
        args.splice(1, 0, c, "color: inherit");
        let index = 0;
        let lastC = 0;
        args[0].replace(/%[a-zA-Z%]/g, (match)=>{
            if (match === "%%") {
                return;
            }
            index++;
            if (match === "%c") {
                lastC = index;
            }
        });
        args.splice(lastC, 0, c);
    }
    exports.log = console.debug || console.log || (()=>{});
    function save2(namespaces) {
        try {
            if (namespaces) {
                exports.storage.setItem("debug", namespaces);
            } else {
                exports.storage.removeItem("debug");
            }
        } catch (error) {}
    }
    function load2() {
        let r;
        try {
            r = exports.storage.getItem("debug") || exports.storage.getItem("DEBUG");
        } catch (error) {}
        if (!r && typeof process !== "undefined" && "env" in process) {
            r = process.env.DEBUG;
        }
        return r;
    }
    function localstorage() {
        try {
            return localStorage;
        } catch (error) {}
    }
    module.exports = common(exports);
    const { formatters } = module.exports;
    formatters.j = function(v) {
        try {
            return JSON.stringify(v);
        } catch (error) {
            return "[UnexpectedJSONParseError]: " + error.message;
        }
    };
});
browser$1.colors;
browser$1.destroy;
browser$1.formatArgs;
browser$1.load;
browser$1.log;
browser$1.save;
browser$1.storage;
browser$1.useColors;
const itrToStream = (itr)=>{
    const it = itr[Symbol.asyncIterator]();
    return new ReadableStream({
        async pull (controller) {
            const chunk = await it.next();
            if (chunk.done) controller.close();
            else controller.enqueue(chunk.value);
        }
    });
};
const baseFetchConfig = (_apiRoot)=>({
        duplex: "half"
    });
const defaultAdapter = "cloudflare";
const debug = browser$1("grammy:warn");
class GrammyError extends Error {
    method;
    payload;
    ok;
    error_code;
    description;
    parameters;
    constructor(message, err, method, payload){
        super(`${message} (${err.error_code}: ${err.description})`);
        this.method = method;
        this.payload = payload;
        this.ok = false;
        this.name = "GrammyError";
        this.error_code = err.error_code;
        this.description = err.description;
        this.parameters = err.parameters ?? {};
    }
}
function toGrammyError(err, method, payload) {
    switch(err.error_code){
        case 401:
            debug("Error 401 means that your bot token is wrong, talk to https://t.me/BotFather to check it.");
            break;
        case 409:
            debug("Error 409 means that you are running your bot several times on long polling. Consider revoking the bot token if you believe that no other instance is running.");
            break;
    }
    return new GrammyError(`Call to '${method}' failed!`, err, method, payload);
}
class HttpError extends Error {
    error;
    constructor(message, error){
        super(message);
        this.error = error;
        this.name = "HttpError";
    }
}
function isTelegramError(err) {
    return typeof err === "object" && err !== null && "status" in err && "statusText" in err;
}
function toHttpError(method, sensitiveLogs, err) {
    let msg = `Network request for '${method}' failed!`;
    if (isTelegramError(err)) msg += ` (${err.status}: ${err.statusText})`;
    if (sensitiveLogs && err instanceof Error) msg += ` ${err.message}`;
    return new HttpError(msg, err);
}
function checkWindows() {
    const global = globalThis;
    const platform = global.process?.platform;
    if (typeof platform === "string") return platform.startsWith("win");
    const os = global.Deno?.build?.os;
    if (typeof os === "string") return os === "windows";
    return global.navigator?.platform?.startsWith("Win") ?? false;
}
const isWindows = checkWindows();
function assertPath(path) {
    if (typeof path !== "string") {
        throw new TypeError(`Path must be a string, received "${JSON.stringify(path)}"`);
    }
}
function stripSuffix(name, suffix) {
    if (suffix.length >= name.length) {
        return name;
    }
    const lenDiff = name.length - suffix.length;
    for(let i = suffix.length - 1; i >= 0; --i){
        if (name.charCodeAt(lenDiff + i) !== suffix.charCodeAt(i)) {
            return name;
        }
    }
    return name.slice(0, -suffix.length);
}
function lastPathSegment(path, isSep, start = 0) {
    let matchedNonSeparator = false;
    let end = path.length;
    for(let i = path.length - 1; i >= start; --i){
        if (isSep(path.charCodeAt(i))) {
            if (matchedNonSeparator) {
                start = i + 1;
                break;
            }
        } else if (!matchedNonSeparator) {
            matchedNonSeparator = true;
            end = i + 1;
        }
    }
    return path.slice(start, end);
}
function assertArgs(path, suffix) {
    assertPath(path);
    if (path.length === 0) return path;
    if (typeof suffix !== "string") {
        throw new TypeError(`Suffix must be a string, received "${JSON.stringify(suffix)}"`);
    }
}
function assertArg(url) {
    url = url instanceof URL ? url : new URL(url);
    if (url.protocol !== "file:") {
        throw new TypeError(`URL must be a file URL: received "${url.protocol}"`);
    }
    return url;
}
function fromFileUrl(url) {
    url = assertArg(url);
    return decodeURIComponent(url.pathname.replace(/%(?![0-9A-Fa-f]{2})/g, "%25"));
}
function stripTrailingSeparators(segment, isSep) {
    if (segment.length <= 1) {
        return segment;
    }
    let end = segment.length;
    for(let i = segment.length - 1; i > 0; i--){
        if (isSep(segment.charCodeAt(i))) {
            end = i;
        } else {
            break;
        }
    }
    return segment.slice(0, end);
}
function isPosixPathSeparator(code) {
    return code === 47;
}
function basename(path, suffix = "") {
    if (path instanceof URL) {
        path = fromFileUrl(path);
    }
    assertArgs(path, suffix);
    const lastSegment = lastPathSegment(path, isPosixPathSeparator);
    const strippedSegment = stripTrailingSeparators(lastSegment, isPosixPathSeparator);
    return suffix ? stripSuffix(strippedSegment, suffix) : strippedSegment;
}
function isPathSeparator(code) {
    return code === 47 || code === 92;
}
function isWindowsDeviceRoot(code) {
    return code >= 97 && code <= 122 || code >= 65 && code <= 90;
}
function fromFileUrl1(url) {
    url = assertArg(url);
    let path = decodeURIComponent(url.pathname.replace(/\//g, "\\").replace(/%(?![0-9A-Fa-f]{2})/g, "%25")).replace(/^\\*([A-Za-z]:)(\\|$)/, "$1\\");
    if (url.hostname !== "") {
        path = `\\\\${url.hostname}${path}`;
    }
    return path;
}
function basename1(path, suffix = "") {
    if (path instanceof URL) {
        path = fromFileUrl1(path);
    }
    assertArgs(path, suffix);
    let start = 0;
    if (path.length >= 2) {
        const drive = path.charCodeAt(0);
        if (isWindowsDeviceRoot(drive)) {
            if (path.charCodeAt(1) === 58) start = 2;
        }
    }
    const lastSegment = lastPathSegment(path, isPathSeparator, start);
    const strippedSegment = stripTrailingSeparators(lastSegment, isPathSeparator);
    return suffix ? stripSuffix(strippedSegment, suffix) : strippedSegment;
}
function basename2(path, suffix = "") {
    return isWindows ? basename1(path, suffix) : basename(path, suffix);
}
class InputFile {
    consumed = false;
    fileData;
    filename;
    constructor(file, filename){
        this.fileData = file;
        filename ??= this.guessFilename(file);
        this.filename = filename;
    }
    guessFilename(file) {
        if (typeof file === "string") return basename2(file);
        if (typeof file !== "object") return undefined;
        if ("url" in file) return basename2(file.url);
        if (!(file instanceof URL)) return undefined;
        return basename2(file.pathname) || basename2(file.hostname);
    }
    toRaw() {
        if (this.consumed) {
            throw new Error("Cannot reuse InputFile data source!");
        }
        const data = this.fileData;
        if (data instanceof Blob) return data.stream();
        if (data instanceof Response) {
            if (!data.ok) {
                throw new Error(`Cannot upload response with HTTP status ${data.status}!`);
            }
            if (data.body === null) throw new Error(`No response body!`);
            this.consumed = true;
            return data.body;
        }
        if (data instanceof URL) return fetchFile(data);
        if ("url" in data) return fetchFile(data.url);
        if (!(data instanceof Uint8Array)) this.consumed = true;
        return data;
    }
    toJSON() {
        throw new Error("InputFile instances must be sent via grammY");
    }
}
async function* fetchFile(url) {
    const controller = new AbortController();
    const { ok, status, body } = await fetch(url, {
        signal: controller.signal
    });
    if (!ok) {
        controller.abort();
        throw new Error(`Download failed, received HTTP status ${status} from '${url}'`);
    }
    if (body === null) {
        throw new Error(`Download failed, no response body from '${url}'`);
    }
    yield* body;
}
function requiresFormDataUpload(payload) {
    return payload instanceof InputFile || typeof payload === "object" && payload !== null && Object.values(payload).some((v)=>Array.isArray(v) ? v.some(requiresFormDataUpload) : v instanceof InputFile || requiresFormDataUpload(v));
}
function str(value) {
    return JSON.stringify(value, (_, v)=>v ?? undefined);
}
function createJsonPayload(payload) {
    return {
        method: "POST",
        headers: {
            "content-type": "application/json",
            connection: "keep-alive"
        },
        body: str(payload)
    };
}
async function* protectItr(itr, onError) {
    try {
        yield* itr;
    } catch (err) {
        onError(err);
    }
}
function createFormDataPayload(payload, onError) {
    const boundary = createBoundary();
    const itr = payloadToMultipartItr(payload, boundary);
    const safeItr = protectItr(itr, onError);
    const stream = itrToStream(safeItr);
    return {
        method: "POST",
        headers: {
            "content-type": `multipart/form-data; boundary=${boundary}`,
            connection: "keep-alive"
        },
        body: stream
    };
}
function createBoundary() {
    return "----------" + randomId(32);
}
function randomId(length = 16) {
    return Array.from(Array(length)).map(()=>Math.random().toString(36)[2] || 0).join("");
}
const enc = new TextEncoder();
async function* payloadToMultipartItr(payload, boundary) {
    const files = collectFiles(payload);
    yield enc.encode(`--${boundary}\r\n`);
    const separator = enc.encode(`\r\n--${boundary}\r\n`);
    let first = true;
    for (const [key, value] of Object.entries(payload)){
        if (value == null) continue;
        if (!first) yield separator;
        yield valuePart(key, value instanceof InputFile ? value.toJSON() : typeof value === "object" ? str(value) : value);
        first = false;
    }
    for (const { id, origin, file } of files){
        if (!first) yield separator;
        yield* filePart(id, origin, file);
        first = false;
    }
    yield enc.encode(`\r\n--${boundary}--\r\n`);
}
function collectFiles(value) {
    if (typeof value !== "object" || value === null) return [];
    return Object.entries(value).flatMap(([k, v])=>{
        if (Array.isArray(v)) return v.flatMap((p)=>collectFiles(p));
        else if (v instanceof InputFile) {
            const id = randomId();
            Object.assign(v, {
                toJSON: ()=>`attach://${id}`
            });
            const origin = k === "media" && "type" in value && typeof value.type === "string" ? value.type : k;
            return {
                id,
                origin,
                file: v
            };
        } else return collectFiles(v);
    });
}
function valuePart(key, value) {
    return enc.encode(`content-disposition:form-data;name="${key}"\r\n\r\n${value}`);
}
async function* filePart(id, origin, input) {
    const filename = input.filename || `${origin}.${getExt(origin)}`;
    if (filename.includes("\r") || filename.includes("\n")) {
        throw new Error(`File paths cannot contain carriage-return (\\r) \
or newline (\\n) characters! Filename for property '${origin}' was:
"""
${filename}
"""`);
    }
    yield enc.encode(`content-disposition:form-data;name="${id}";filename=${filename}\r\ncontent-type:application/octet-stream\r\n\r\n`);
    const data = await input.toRaw();
    if (data instanceof Uint8Array) yield data;
    else yield* data;
}
function getExt(key) {
    switch(key){
        case "certificate":
            return "pem";
        case "photo":
        case "thumbnail":
            return "jpg";
        case "voice":
            return "ogg";
        case "audio":
            return "mp3";
        case "animation":
        case "video":
        case "video_note":
            return "mp4";
        case "sticker":
            return "webp";
        default:
            return "dat";
    }
}
const debug1 = browser$1("grammy:core");
function concatTransformer(prev, trans) {
    return (method, payload, signal)=>trans(prev, method, payload, signal);
}
class ApiClient {
    token;
    webhookReplyEnvelope;
    options;
    fetch;
    hasUsedWebhookReply;
    installedTransformers;
    constructor(token, options = {}, webhookReplyEnvelope = {}){
        this.token = token;
        this.webhookReplyEnvelope = webhookReplyEnvelope;
        this.hasUsedWebhookReply = false;
        this.installedTransformers = [];
        this.call = async (method, p, signal)=>{
            const payload = p ?? {};
            debug1(`Calling ${method}`);
            if (signal !== undefined) validateSignal(method, payload, signal);
            const opts = this.options;
            const formDataRequired = requiresFormDataUpload(payload);
            if (this.webhookReplyEnvelope.send !== undefined && !this.hasUsedWebhookReply && !formDataRequired && opts.canUseWebhookReply(method)) {
                this.hasUsedWebhookReply = true;
                const config = createJsonPayload({
                    ...payload,
                    method
                });
                await this.webhookReplyEnvelope.send(config.body);
                return {
                    ok: true,
                    result: true
                };
            }
            const { controller, unregisterSignal } = createAbortControllerFromSignal(signal);
            const timeout = createTimeout(controller, opts.timeoutSeconds, method);
            const streamErr = createStreamError(controller);
            const url = opts.buildUrl(opts.apiRoot, this.token, method, opts.environment);
            const config = formDataRequired ? createFormDataPayload(payload, (err)=>streamErr.catch(err)) : createJsonPayload(payload);
            const sig = controller.signal;
            const options = {
                ...opts.baseFetchConfig,
                signal: sig,
                ...config
            };
            const successPromise = this.fetch(url, options).then((res)=>res.json());
            const operations = [
                successPromise,
                streamErr.promise,
                timeout.promise
            ];
            try {
                return await Promise.race(operations);
            } catch (error) {
                throw toHttpError(method, opts.sensitiveLogs, error);
            } finally{
                if (timeout.handle !== undefined) clearTimeout(timeout.handle);
                unregisterSignal?.();
            }
        };
        const apiRoot = options.apiRoot ?? "https://api.telegram.org";
        const environment = options.environment ?? "prod";
        const { fetch: customFetch } = options;
        const fetchFn = customFetch ?? fetch;
        this.options = {
            apiRoot,
            environment,
            buildUrl: options.buildUrl ?? defaultBuildUrl,
            timeoutSeconds: options.timeoutSeconds ?? 500,
            baseFetchConfig: {
                ...baseFetchConfig(apiRoot),
                ...options.baseFetchConfig
            },
            canUseWebhookReply: options.canUseWebhookReply ?? (()=>false),
            sensitiveLogs: options.sensitiveLogs ?? false,
            fetch: (...args)=>fetchFn(...args)
        };
        this.fetch = this.options.fetch;
        if (this.options.apiRoot.endsWith("/")) {
            throw new Error(`Remove the trailing '/' from the 'apiRoot' option (use '${this.options.apiRoot.substring(0, this.options.apiRoot.length - 1)}' instead of '${this.options.apiRoot}')`);
        }
    }
    call;
    use(...transformers) {
        this.call = transformers.reduce(concatTransformer, this.call);
        this.installedTransformers.push(...transformers);
        return this;
    }
    async callApi(method, payload, signal) {
        const data = await this.call(method, payload, signal);
        if (data.ok) return data.result;
        else throw toGrammyError(data, method, payload);
    }
}
const methodsWithoutPayload = {
    getMe: true,
    getWebhookInfo: true,
    getForumTopicIconStickers: true,
    getAvailableGifts: true,
    logOut: true,
    close: true,
    getMyStarBalance: true,
    removeMyProfilePhoto: true,
    getChatShareThemeBackdrops: true
};
function createRawApi(token, options, webhookReplyEnvelope) {
    const client = new ApiClient(token, options, webhookReplyEnvelope);
    const proxyHandler = {
        get (_, m) {
            return m === "toJSON" ? "__internal" : Object.prototype.hasOwnProperty.call(methodsWithoutPayload, m) ? client.callApi.bind(client, m, {}) : client.callApi.bind(client, m);
        },
        ...proxyMethods
    };
    const raw = new Proxy({}, proxyHandler);
    const installedTransformers = client.installedTransformers;
    const api = {
        raw,
        installedTransformers,
        use: (...t)=>{
            client.use(...t);
            return api;
        }
    };
    return api;
}
const defaultBuildUrl = (root, token, method, env)=>{
    const prefix = env === "test" ? "test/" : "";
    return `${root}/bot${token}/${prefix}${method}`;
};
const proxyMethods = {
    set () {
        return false;
    },
    defineProperty () {
        return false;
    },
    deleteProperty () {
        return false;
    },
    ownKeys () {
        return [];
    }
};
function createTimeout(controller, seconds, method) {
    let handle = undefined;
    const promise = new Promise((_, reject)=>{
        handle = setTimeout(()=>{
            const msg = `Request to '${method}' timed out after ${seconds} seconds`;
            reject(new Error(msg));
            controller.abort();
        }, 1000 * seconds);
    });
    return {
        promise,
        handle
    };
}
function createStreamError(abortController) {
    let onError = (err)=>{
        throw err;
    };
    const promise = new Promise((_, reject)=>{
        onError = (err)=>{
            reject(err);
            abortController.abort();
        };
    });
    return {
        promise,
        catch: onError
    };
}
function createAbortControllerFromSignal(signal) {
    const controller = new AbortController();
    if (signal === undefined) {
        return {
            controller,
            unregisterSignal: undefined
        };
    }
    const sig = signal;
    function abort() {
        controller.abort();
        unregisterSignal();
    }
    function unregisterSignal() {
        sig.removeEventListener("abort", abort);
    }
    if (sig.aborted) abort();
    else sig.addEventListener("abort", abort);
    return {
        controller: {
            abort,
            signal: controller.signal
        },
        unregisterSignal
    };
}
function validateSignal(method, payload, signal) {
    if (typeof signal?.addEventListener === "function") {
        return;
    }
    let payload0 = JSON.stringify(payload);
    if (payload0.length > 20) {
        payload0 = payload0.substring(0, 16) + " ...";
    }
    let payload1 = JSON.stringify(signal);
    if (payload1.length > 20) {
        payload1 = payload1.substring(0, 16) + " ...";
    }
    throw new Error(`Incorrect abort signal instance found! \
You passed two payloads to '${method}' but you should merge \
the second one containing '${payload1}' into the first one \
containing '${payload0}'! If you are using context shortcuts, \
you may want to use a method on 'ctx.api' instead.

If you want to prevent such mistakes in the future, \
consider using TypeScript. https://www.typescriptlang.org/`);
}
class Api {
    token;
    options;
    raw;
    config;
    constructor(token, options, webhookReplyEnvelope){
        this.token = token;
        this.options = options;
        const { raw, use, installedTransformers } = createRawApi(token, options, webhookReplyEnvelope);
        this.raw = raw;
        this.config = {
            use,
            installedTransformers: ()=>installedTransformers.slice()
        };
    }
    getUpdates(other, signal) {
        return this.raw.getUpdates({
            ...other
        }, signal);
    }
    setWebhook(url, other, signal) {
        return this.raw.setWebhook({
            url,
            ...other
        }, signal);
    }
    deleteWebhook(other, signal) {
        return this.raw.deleteWebhook({
            ...other
        }, signal);
    }
    getWebhookInfo(signal) {
        return this.raw.getWebhookInfo(signal);
    }
    getMe(signal) {
        return this.raw.getMe(signal);
    }
    logOut(signal) {
        return this.raw.logOut(signal);
    }
    close(signal) {
        return this.raw.close(signal);
    }
    sendMessage(chat_id, text, other, signal) {
        return this.raw.sendMessage({
            chat_id,
            text,
            ...other
        }, signal);
    }
    sendMessageEphemeralForCallback(callback_query_id, text, other, signal) {
        const ephemeral_message_parameters = {
            callback_query_id,
            ...other?.ephemeral_message_parameters ?? {}
        };
        return this.raw.sendMessage({
            text,
            ...other,
            ephemeral_message_parameters
        }, signal);
    }
    sendRichMessage(chat_id, rich_message, other, signal) {
        return this.raw.sendRichMessage({
            chat_id,
            rich_message,
            ...other
        }, signal);
    }
    sendRichMessageEphemeralForCallback(callback_query_id, rich_message, other, signal) {
        const ephemeral_message_parameters = {
            callback_query_id,
            ...other?.ephemeral_message_parameters ?? {}
        };
        return this.raw.sendRichMessage({
            rich_message,
            ...other,
            ephemeral_message_parameters
        }, signal);
    }
    forwardMessage(chat_id, from_chat_id, message_id, other, signal) {
        return this.raw.forwardMessage({
            chat_id,
            from_chat_id,
            message_id,
            ...other
        }, signal);
    }
    forwardMessages(chat_id, from_chat_id, message_ids, other, signal) {
        return this.raw.forwardMessages({
            chat_id,
            from_chat_id,
            message_ids,
            ...other
        }, signal);
    }
    copyMessage(chat_id, from_chat_id, message_id, other, signal) {
        return this.raw.copyMessage({
            chat_id,
            from_chat_id,
            message_id,
            ...other
        }, signal);
    }
    copyMessages(chat_id, from_chat_id, message_ids, other, signal) {
        return this.raw.copyMessages({
            chat_id,
            from_chat_id,
            message_ids,
            ...other
        }, signal);
    }
    sendPhoto(chat_id, photo, other, signal) {
        return this.raw.sendPhoto({
            chat_id,
            photo,
            ...other
        }, signal);
    }
    sendPhotoEphemeralForCallback(callback_query_id, photo, other, signal) {
        const ephemeral_message_parameters = {
            callback_query_id,
            ...other?.ephemeral_message_parameters ?? {}
        };
        return this.raw.sendPhoto({
            photo,
            ...other,
            ephemeral_message_parameters
        }, signal);
    }
    sendLivePhoto(chat_id, live_photo, photo, other, signal) {
        return this.raw.sendLivePhoto({
            chat_id,
            live_photo,
            photo,
            ...other
        }, signal);
    }
    sendLivePhotoEphemeralForCallback(callback_query_id, live_photo, photo, other, signal) {
        const ephemeral_message_parameters = {
            callback_query_id,
            ...other?.ephemeral_message_parameters ?? {}
        };
        return this.raw.sendLivePhoto({
            live_photo,
            photo,
            ...other,
            ephemeral_message_parameters
        }, signal);
    }
    sendAudio(chat_id, audio, other, signal) {
        return this.raw.sendAudio({
            chat_id,
            audio,
            ...other
        }, signal);
    }
    sendAudioEphemeralForCallback(callback_query_id, audio, other, signal) {
        const ephemeral_message_parameters = {
            callback_query_id,
            ...other?.ephemeral_message_parameters ?? {}
        };
        return this.raw.sendAudio({
            audio,
            ...other,
            ephemeral_message_parameters
        }, signal);
    }
    sendDocument(chat_id, document1, other, signal) {
        return this.raw.sendDocument({
            chat_id,
            document: document1,
            ...other
        }, signal);
    }
    sendDocumentEphemeralForCallback(callback_query_id, document1, other, signal) {
        const ephemeral_message_parameters = {
            callback_query_id,
            ...other?.ephemeral_message_parameters ?? {}
        };
        return this.raw.sendDocument({
            document: document1,
            ...other,
            ephemeral_message_parameters
        }, signal);
    }
    sendVideo(chat_id, video, other, signal) {
        return this.raw.sendVideo({
            chat_id,
            video,
            ...other
        }, signal);
    }
    sendVideoEphemeralForCallback(callback_query_id, video, other, signal) {
        const ephemeral_message_parameters = {
            callback_query_id,
            ...other?.ephemeral_message_parameters ?? {}
        };
        return this.raw.sendVideo({
            video,
            ...other,
            ephemeral_message_parameters
        }, signal);
    }
    sendAnimation(chat_id, animation, other, signal) {
        return this.raw.sendAnimation({
            chat_id,
            animation,
            ...other
        }, signal);
    }
    sendAnimationEphemeralForCallback(callback_query_id, animation, other, signal) {
        const ephemeral_message_parameters = {
            callback_query_id,
            ...other?.ephemeral_message_parameters ?? {}
        };
        return this.raw.sendAnimation({
            animation,
            ...other,
            ephemeral_message_parameters
        }, signal);
    }
    sendVoice(chat_id, voice, other, signal) {
        return this.raw.sendVoice({
            chat_id,
            voice,
            ...other
        }, signal);
    }
    sendVoiceEphemeralForCallback(callback_query_id, voice, other, signal) {
        const ephemeral_message_parameters = {
            callback_query_id,
            ...other?.ephemeral_message_parameters ?? {}
        };
        return this.raw.sendVoice({
            voice,
            ...other,
            ephemeral_message_parameters
        }, signal);
    }
    sendVideoNote(chat_id, video_note, other, signal) {
        return this.raw.sendVideoNote({
            chat_id,
            video_note,
            ...other
        }, signal);
    }
    sendVideoNoteEphemeralForCallback(callback_query_id, video_note, other, signal) {
        const ephemeral_message_parameters = {
            callback_query_id,
            ...other?.ephemeral_message_parameters ?? {}
        };
        return this.raw.sendVideoNote({
            video_note,
            ...other,
            ephemeral_message_parameters
        }, signal);
    }
    sendWidget(chat_id, html, other, signal) {
        return this.raw.sendWidget({
            chat_id,
            html,
            ...other
        }, signal);
    }
    sendSharedWidget(chat_id, widget_id, other, signal) {
        return this.raw.sendSharedWidget({
            chat_id,
            widget_id,
            ...other
        }, signal);
    }
    sendPaidMedia(chat_id, star_count, media, other, signal) {
        return this.raw.sendPaidMedia({
            chat_id,
            star_count,
            media,
            ...other
        }, signal);
    }
    sendMediaGroup(chat_id, media, other, signal) {
        return this.raw.sendMediaGroup({
            chat_id,
            media,
            ...other
        }, signal);
    }
    sendLocation(chat_id, latitude, longitude, other, signal) {
        return this.raw.sendLocation({
            chat_id,
            latitude,
            longitude,
            ...other
        }, signal);
    }
    sendLocationEphemeralForCallback(callback_query_id, latitude, longitude, other, signal) {
        const ephemeral_message_parameters = {
            callback_query_id,
            ...other?.ephemeral_message_parameters ?? {}
        };
        return this.raw.sendLocation({
            latitude,
            longitude,
            ...other,
            ephemeral_message_parameters
        }, signal);
    }
    editMessageLiveLocation(chat_id, message_id, latitude, longitude, other, signal) {
        return this.raw.editMessageLiveLocation({
            chat_id,
            message_id,
            latitude,
            longitude,
            ...other
        }, signal);
    }
    editMessageLiveLocationInline(inline_message_id, latitude, longitude, other, signal) {
        return this.raw.editMessageLiveLocation({
            inline_message_id,
            latitude,
            longitude,
            ...other
        }, signal);
    }
    stopMessageLiveLocation(chat_id, message_id, other, signal) {
        return this.raw.stopMessageLiveLocation({
            chat_id,
            message_id,
            ...other
        }, signal);
    }
    stopMessageLiveLocationInline(inline_message_id, other, signal) {
        return this.raw.stopMessageLiveLocation({
            inline_message_id,
            ...other
        }, signal);
    }
    sendVenue(chat_id, latitude, longitude, title, address, other, signal) {
        return this.raw.sendVenue({
            chat_id,
            latitude,
            longitude,
            title,
            address,
            ...other
        }, signal);
    }
    sendVenueEphemeralForCallback(callback_query_id, latitude, longitude, title, address, other, signal) {
        const ephemeral_message_parameters = {
            callback_query_id,
            ...other?.ephemeral_message_parameters ?? {}
        };
        return this.raw.sendVenue({
            latitude,
            longitude,
            title,
            address,
            ...other,
            ephemeral_message_parameters
        }, signal);
    }
    sendContact(chat_id, phone_number, first_name, other, signal) {
        return this.raw.sendContact({
            chat_id,
            phone_number,
            first_name,
            ...other
        }, signal);
    }
    sendContactEphemeralForCallback(callback_query_id, phone_number, first_name, other, signal) {
        const ephemeral_message_parameters = {
            callback_query_id,
            ...other?.ephemeral_message_parameters ?? {}
        };
        return this.raw.sendContact({
            phone_number,
            first_name,
            ...other,
            ephemeral_message_parameters
        }, signal);
    }
    sendPoll(chat_id, question, options, other, signal) {
        const opts = options.map((o)=>typeof o === "string" ? {
                text: o
            } : o);
        return this.raw.sendPoll({
            chat_id,
            question,
            options: opts,
            ...other
        }, signal);
    }
    sendChecklist(business_connection_id, chat_id, checklist, other, signal) {
        return this.raw.sendChecklist({
            business_connection_id,
            chat_id,
            checklist,
            ...other
        }, signal);
    }
    editMessageChecklist(business_connection_id, chat_id, message_id, checklist, other, signal) {
        return this.raw.editMessageChecklist({
            business_connection_id,
            chat_id,
            message_id,
            checklist,
            ...other
        }, signal);
    }
    sendDice(chat_id, emoji, other, signal) {
        return this.raw.sendDice({
            chat_id,
            emoji,
            ...other
        }, signal);
    }
    setMessageReaction(chat_id, message_id, reaction, other, signal) {
        return this.raw.setMessageReaction({
            chat_id,
            message_id,
            reaction,
            ...other
        }, signal);
    }
    sendMessageDraft(chat_id, draft_id, text, other, signal) {
        return this.raw.sendMessageDraft({
            chat_id,
            draft_id,
            text,
            ...other
        }, signal);
    }
    sendRichMessageDraft(chat_id, draft_id, rich_message, other, signal) {
        return this.raw.sendRichMessageDraft({
            chat_id,
            draft_id,
            rich_message,
            ...other
        }, signal);
    }
    sendChatAction(chat_id, action, other, signal) {
        return this.raw.sendChatAction({
            chat_id,
            action,
            ...other
        }, signal);
    }
    getUserProfilePhotos(user_id, other, signal) {
        return this.raw.getUserProfilePhotos({
            user_id,
            ...other
        }, signal);
    }
    getUserProfileAudios(user_id, other, signal) {
        return this.raw.getUserProfileAudios({
            user_id,
            ...other
        }, signal);
    }
    setUserEmojiStatus(user_id, other, signal) {
        return this.raw.setUserEmojiStatus({
            user_id,
            ...other
        }, signal);
    }
    getUserChatBoosts(chat_id, user_id, signal) {
        return this.raw.getUserChatBoosts({
            chat_id,
            user_id
        }, signal);
    }
    getUserGifts(user_id, other, signal) {
        return this.raw.getUserGifts({
            user_id,
            ...other
        }, signal);
    }
    getChatGifts(chat_id, other, signal) {
        return this.raw.getChatGifts({
            chat_id,
            ...other
        }, signal);
    }
    getUniqueGift(name, signal) {
        return this.raw.getUniqueGift({
            name
        }, signal);
    }
    getBusinessConnection(business_connection_id, signal) {
        return this.raw.getBusinessConnection({
            business_connection_id
        }, signal);
    }
    getManagedBotToken(user_id, signal) {
        return this.raw.getManagedBotToken({
            user_id
        }, signal);
    }
    replaceManagedBotToken(user_id, signal) {
        return this.raw.replaceManagedBotToken({
            user_id
        }, signal);
    }
    getManagedBotAccessSettings(user_id, signal) {
        return this.raw.getManagedBotAccessSettings({
            user_id
        }, signal);
    }
    setManagedBotAccessSettings(user_id, is_access_restricted, other, signal) {
        return this.raw.setManagedBotAccessSettings({
            user_id,
            is_access_restricted,
            ...other
        }, signal);
    }
    getFile(file_id, signal) {
        return this.raw.getFile({
            file_id
        }, signal);
    }
    kickChatMember(...args) {
        return this.banChatMember(...args);
    }
    banChatMember(chat_id, user_id, other, signal) {
        return this.raw.banChatMember({
            chat_id,
            user_id,
            ...other
        }, signal);
    }
    unbanChatMember(chat_id, user_id, other, signal) {
        return this.raw.unbanChatMember({
            chat_id,
            user_id,
            ...other
        }, signal);
    }
    restrictChatMember(chat_id, user_id, permissions, other, signal) {
        return this.raw.restrictChatMember({
            chat_id,
            user_id,
            permissions,
            ...other
        }, signal);
    }
    promoteChatMember(chat_id, user_id, other, signal) {
        return this.raw.promoteChatMember({
            chat_id,
            user_id,
            ...other
        }, signal);
    }
    setChatAdministratorCustomTitle(chat_id, user_id, custom_title, signal) {
        return this.raw.setChatAdministratorCustomTitle({
            chat_id,
            user_id,
            custom_title
        }, signal);
    }
    setChatMemberTag(chat_id, user_id, tag, signal) {
        return this.raw.setChatMemberTag({
            chat_id,
            user_id,
            tag
        }, signal);
    }
    banChatSenderChat(chat_id, sender_chat_id, signal) {
        return this.raw.banChatSenderChat({
            chat_id,
            sender_chat_id
        }, signal);
    }
    unbanChatSenderChat(chat_id, sender_chat_id, signal) {
        return this.raw.unbanChatSenderChat({
            chat_id,
            sender_chat_id
        }, signal);
    }
    setChatPermissions(chat_id, permissions, other, signal) {
        return this.raw.setChatPermissions({
            chat_id,
            permissions,
            ...other
        }, signal);
    }
    exportChatInviteLink(chat_id, signal) {
        return this.raw.exportChatInviteLink({
            chat_id
        }, signal);
    }
    createChatInviteLink(chat_id, other, signal) {
        return this.raw.createChatInviteLink({
            chat_id,
            ...other
        }, signal);
    }
    editChatInviteLink(chat_id, invite_link, other, signal) {
        return this.raw.editChatInviteLink({
            chat_id,
            invite_link,
            ...other
        }, signal);
    }
    createChatSubscriptionInviteLink(chat_id, subscription_period, subscription_price, other, signal) {
        return this.raw.createChatSubscriptionInviteLink({
            chat_id,
            subscription_period,
            subscription_price,
            ...other
        }, signal);
    }
    editChatSubscriptionInviteLink(chat_id, invite_link, other, signal) {
        return this.raw.editChatSubscriptionInviteLink({
            chat_id,
            invite_link,
            ...other
        }, signal);
    }
    revokeChatInviteLink(chat_id, invite_link, signal) {
        return this.raw.revokeChatInviteLink({
            chat_id,
            invite_link
        }, signal);
    }
    approveChatJoinRequest(chat_id, user_id, signal) {
        return this.raw.approveChatJoinRequest({
            chat_id,
            user_id
        }, signal);
    }
    declineChatJoinRequest(chat_id, user_id, signal) {
        return this.raw.declineChatJoinRequest({
            chat_id,
            user_id
        }, signal);
    }
    answerChatJoinRequestQuery(chat_join_request_query_id, result, signal) {
        return this.raw.answerChatJoinRequestQuery({
            chat_join_request_query_id,
            result
        }, signal);
    }
    sendChatJoinRequestWebApp(chat_join_request_query_id, web_app_url, signal) {
        return this.raw.sendChatJoinRequestWebApp({
            chat_join_request_query_id,
            web_app_url
        }, signal);
    }
    approveSuggestedPost(chat_id, message_id, other, signal) {
        return this.raw.approveSuggestedPost({
            chat_id,
            message_id,
            ...other
        }, signal);
    }
    declineSuggestedPost(chat_id, message_id, other, signal) {
        return this.raw.declineSuggestedPost({
            chat_id,
            message_id,
            ...other
        }, signal);
    }
    setChatPhoto(chat_id, photo, signal) {
        return this.raw.setChatPhoto({
            chat_id,
            photo
        }, signal);
    }
    deleteChatPhoto(chat_id, signal) {
        return this.raw.deleteChatPhoto({
            chat_id
        }, signal);
    }
    setChatTitle(chat_id, title, signal) {
        return this.raw.setChatTitle({
            chat_id,
            title
        }, signal);
    }
    setChatDescription(chat_id, description, signal) {
        return this.raw.setChatDescription({
            chat_id,
            description
        }, signal);
    }
    pinChatMessage(chat_id, message_id, other, signal) {
        return this.raw.pinChatMessage({
            chat_id,
            message_id,
            ...other
        }, signal);
    }
    unpinChatMessage(chat_id, message_id, other, signal) {
        return this.raw.unpinChatMessage({
            chat_id,
            message_id,
            ...other
        }, signal);
    }
    unpinAllChatMessages(chat_id, signal) {
        return this.raw.unpinAllChatMessages({
            chat_id
        }, signal);
    }
    leaveChat(chat_id, signal) {
        return this.raw.leaveChat({
            chat_id
        }, signal);
    }
    getChat(chat_id, signal) {
        return this.raw.getChat({
            chat_id
        }, signal);
    }
    getChatAdministrators(chat_id, other, signal) {
        return this.raw.getChatAdministrators({
            chat_id,
            ...other
        }, signal);
    }
    getChatMembersCount(...args) {
        return this.getChatMemberCount(...args);
    }
    getChatMemberCount(chat_id, signal) {
        return this.raw.getChatMemberCount({
            chat_id
        }, signal);
    }
    getChatMember(chat_id, user_id, signal) {
        return this.raw.getChatMember({
            chat_id,
            user_id
        }, signal);
    }
    getChatShareThemeBackdrops(signal) {
        return this.raw.getChatShareThemeBackdrops(signal);
    }
    getUserPersonalChatMessages(user_id, limit, signal) {
        return this.raw.getUserPersonalChatMessages({
            user_id,
            limit
        }, signal);
    }
    setChatStickerSet(chat_id, sticker_set_name, signal) {
        return this.raw.setChatStickerSet({
            chat_id,
            sticker_set_name
        }, signal);
    }
    deleteChatStickerSet(chat_id, signal) {
        return this.raw.deleteChatStickerSet({
            chat_id
        }, signal);
    }
    getForumTopicIconStickers(signal) {
        return this.raw.getForumTopicIconStickers(signal);
    }
    createForumTopic(chat_id, name, other, signal) {
        return this.raw.createForumTopic({
            chat_id,
            name,
            ...other
        }, signal);
    }
    editForumTopic(chat_id, message_thread_id, other, signal) {
        return this.raw.editForumTopic({
            chat_id,
            message_thread_id,
            ...other
        }, signal);
    }
    closeForumTopic(chat_id, message_thread_id, signal) {
        return this.raw.closeForumTopic({
            chat_id,
            message_thread_id
        }, signal);
    }
    reopenForumTopic(chat_id, message_thread_id, signal) {
        return this.raw.reopenForumTopic({
            chat_id,
            message_thread_id
        }, signal);
    }
    deleteForumTopic(chat_id, message_thread_id, signal) {
        return this.raw.deleteForumTopic({
            chat_id,
            message_thread_id
        }, signal);
    }
    unpinAllForumTopicMessages(chat_id, message_thread_id, signal) {
        return this.raw.unpinAllForumTopicMessages({
            chat_id,
            message_thread_id
        }, signal);
    }
    editGeneralForumTopic(chat_id, name, signal) {
        return this.raw.editGeneralForumTopic({
            chat_id,
            name
        }, signal);
    }
    closeGeneralForumTopic(chat_id, signal) {
        return this.raw.closeGeneralForumTopic({
            chat_id
        }, signal);
    }
    reopenGeneralForumTopic(chat_id, signal) {
        return this.raw.reopenGeneralForumTopic({
            chat_id
        }, signal);
    }
    hideGeneralForumTopic(chat_id, signal) {
        return this.raw.hideGeneralForumTopic({
            chat_id
        }, signal);
    }
    unhideGeneralForumTopic(chat_id, signal) {
        return this.raw.unhideGeneralForumTopic({
            chat_id
        }, signal);
    }
    unpinAllGeneralForumTopicMessages(chat_id, signal) {
        return this.raw.unpinAllGeneralForumTopicMessages({
            chat_id
        }, signal);
    }
    answerCallbackQuery(callback_query_id, other, signal) {
        return this.raw.answerCallbackQuery({
            callback_query_id,
            ...other
        }, signal);
    }
    answerWidgetQuery(widget_query_id, other, signal) {
        return this.raw.answerWidgetQuery({
            widget_query_id,
            ...other
        }, signal);
    }
    answerGuestQuery(guest_query_id, result, signal) {
        return this.raw.answerGuestQuery({
            guest_query_id,
            result
        }, signal);
    }
    setMyName(name, other, signal) {
        return this.raw.setMyName({
            name,
            ...other
        }, signal);
    }
    getMyName(other, signal) {
        return this.raw.getMyName(other ?? {}, signal);
    }
    setMyCommands(commands, other, signal) {
        return this.raw.setMyCommands({
            commands,
            ...other
        }, signal);
    }
    deleteMyCommands(other, signal) {
        return this.raw.deleteMyCommands({
            ...other
        }, signal);
    }
    getMyCommands(other, signal) {
        return this.raw.getMyCommands({
            ...other
        }, signal);
    }
    setMyDescription(description, other, signal) {
        return this.raw.setMyDescription({
            description,
            ...other
        }, signal);
    }
    getMyDescription(other, signal) {
        return this.raw.getMyDescription({
            ...other
        }, signal);
    }
    setMyShortDescription(short_description, other, signal) {
        return this.raw.setMyShortDescription({
            short_description,
            ...other
        }, signal);
    }
    getMyShortDescription(other, signal) {
        return this.raw.getMyShortDescription({
            ...other
        }, signal);
    }
    setMyProfilePhoto(photo, signal) {
        return this.raw.setMyProfilePhoto({
            photo
        }, signal);
    }
    setMySettings(other, signal) {
        return this.raw.setMySettings({
            ...other
        }, signal);
    }
    removeMyProfilePhoto(signal) {
        return this.raw.removeMyProfilePhoto(signal);
    }
    setChatMenuButton(other, signal) {
        return this.raw.setChatMenuButton({
            ...other
        }, signal);
    }
    getChatMenuButton(other, signal) {
        return this.raw.getChatMenuButton({
            ...other
        }, signal);
    }
    setMyDefaultAdministratorRights(other, signal) {
        return this.raw.setMyDefaultAdministratorRights({
            ...other
        }, signal);
    }
    getMyDefaultAdministratorRights(other, signal) {
        return this.raw.getMyDefaultAdministratorRights({
            ...other
        }, signal);
    }
    getMyStarBalance(signal) {
        return this.raw.getMyStarBalance(signal);
    }
    editMessageText(chat_id, message_id, text_or_rich_message, other, signal) {
        return this.raw.editMessageText(typeof text_or_rich_message === "string" ? {
            chat_id,
            message_id,
            text: text_or_rich_message,
            ...other
        } : {
            chat_id,
            message_id,
            rich_message: text_or_rich_message,
            ...other
        }, signal);
    }
    editMessageTextInline(inline_message_id, text_or_rich_message, other, signal) {
        return this.raw.editMessageText(typeof text_or_rich_message === "string" ? {
            inline_message_id,
            text: text_or_rich_message,
            ...other
        } : {
            inline_message_id,
            rich_message: text_or_rich_message,
            ...other
        }, signal);
    }
    editMessageCaption(chat_id, message_id, other, signal) {
        return this.raw.editMessageCaption({
            chat_id,
            message_id,
            ...other
        }, signal);
    }
    editMessageCaptionInline(inline_message_id, other, signal) {
        return this.raw.editMessageCaption({
            inline_message_id,
            ...other
        }, signal);
    }
    editMessageMedia(chat_id, message_id, media, other, signal) {
        return this.raw.editMessageMedia({
            chat_id,
            message_id,
            media,
            ...other
        }, signal);
    }
    editMessageMediaInline(inline_message_id, media, other, signal) {
        return this.raw.editMessageMedia({
            inline_message_id,
            media,
            ...other
        }, signal);
    }
    editMessageWidgetData(chat_id, message_id, other, signal) {
        return this.raw.editMessageWidgetData({
            chat_id,
            message_id,
            ...other
        }, signal);
    }
    editMessageWidgetDataInline(inline_message_id, other, signal) {
        return this.raw.editMessageWidgetData({
            inline_message_id,
            ...other
        }, signal);
    }
    editSharedWidgetData(widget_id, public_data, other, signal) {
        return this.raw.editSharedWidgetData({
            widget_id,
            public_data,
            ...other
        }, signal);
    }
    editMessageReplyMarkup(chat_id, message_id, other, signal) {
        return this.raw.editMessageReplyMarkup({
            chat_id,
            message_id,
            ...other
        }, signal);
    }
    editMessageReplyMarkupInline(inline_message_id, other, signal) {
        return this.raw.editMessageReplyMarkup({
            inline_message_id,
            ...other
        }, signal);
    }
    stopPoll(chat_id, message_id, other, signal) {
        return this.raw.stopPoll({
            chat_id,
            message_id,
            ...other
        }, signal);
    }
    editEphemeralMessageText(chat_id, receiver_user_id, ephemeral_message_id, text_or_rich_message, other, signal) {
        return this.raw.editEphemeralMessageText(typeof text_or_rich_message === "string" ? {
            chat_id,
            receiver_user_id,
            ephemeral_message_id,
            text: text_or_rich_message,
            ...other
        } : {
            chat_id,
            receiver_user_id,
            ephemeral_message_id,
            rich_message: text_or_rich_message,
            ...other
        }, signal);
    }
    editEphemeralMessageMedia(chat_id, receiver_user_id, ephemeral_message_id, media, other, signal) {
        return this.raw.editEphemeralMessageMedia({
            chat_id,
            receiver_user_id,
            ephemeral_message_id,
            media,
            ...other
        }, signal);
    }
    editEphemeralMessageCaption(chat_id, receiver_user_id, ephemeral_message_id, caption, other, signal) {
        return this.raw.editEphemeralMessageCaption({
            chat_id,
            receiver_user_id,
            ephemeral_message_id,
            caption,
            ...other
        }, signal);
    }
    editEphemeralMessageReplyMarkup(chat_id, receiver_user_id, ephemeral_message_id, other, signal) {
        return this.raw.editEphemeralMessageReplyMarkup({
            chat_id,
            receiver_user_id,
            ephemeral_message_id,
            ...other
        }, signal);
    }
    deleteMessage(chat_id, message_id, signal) {
        return this.raw.deleteMessage({
            chat_id,
            message_id
        }, signal);
    }
    deleteMessages(chat_id, message_ids, signal) {
        return this.raw.deleteMessages({
            chat_id,
            message_ids
        }, signal);
    }
    deleteEphemeralMessage(chat_id, receiver_user_id, ephemeral_message_id, signal) {
        return this.raw.deleteEphemeralMessage({
            chat_id,
            receiver_user_id,
            ephemeral_message_id
        }, signal);
    }
    deleteMessageReactionUser(chat_id, message_id, user_id, other, signal) {
        return this.raw.deleteMessageReaction({
            chat_id,
            message_id,
            user_id,
            ...other
        }, signal);
    }
    deleteMessageReactionChat(chat_id, message_id, actor_chat_id, other, signal) {
        return this.raw.deleteMessageReaction({
            chat_id,
            message_id,
            actor_chat_id,
            ...other
        }, signal);
    }
    deleteAllMessageReactionsUser(chat_id, user_id, other, signal) {
        return this.raw.deleteAllMessageReactions({
            chat_id,
            user_id,
            ...other
        }, signal);
    }
    deleteAllMessageReactionsChat(chat_id, actor_chat_id, other, signal) {
        return this.raw.deleteAllMessageReactions({
            chat_id,
            actor_chat_id,
            ...other
        }, signal);
    }
    deleteBusinessMessages(business_connection_id, message_ids, signal) {
        return this.raw.deleteBusinessMessages({
            business_connection_id,
            message_ids
        }, signal);
    }
    setBusinessAccountName(business_connection_id, first_name, other, signal) {
        return this.raw.setBusinessAccountName({
            business_connection_id,
            first_name,
            ...other
        }, signal);
    }
    setBusinessAccountUsername(business_connection_id, username, signal) {
        return this.raw.setBusinessAccountUsername({
            business_connection_id,
            username
        }, signal);
    }
    setBusinessAccountBio(business_connection_id, bio, signal) {
        return this.raw.setBusinessAccountBio({
            business_connection_id,
            bio
        }, signal);
    }
    setBusinessAccountProfilePhoto(business_connection_id, photo, other, signal) {
        return this.raw.setBusinessAccountProfilePhoto({
            business_connection_id,
            photo,
            ...other
        }, signal);
    }
    removeBusinessAccountProfilePhoto(business_connection_id, other, signal) {
        return this.raw.removeBusinessAccountProfilePhoto({
            business_connection_id,
            ...other
        }, signal);
    }
    setBusinessAccountGiftSettings(business_connection_id, show_gift_button, accepted_gift_types, signal) {
        return this.raw.setBusinessAccountGiftSettings({
            business_connection_id,
            show_gift_button,
            accepted_gift_types
        }, signal);
    }
    getBusinessAccountStarBalance(business_connection_id, signal) {
        return this.raw.getBusinessAccountStarBalance({
            business_connection_id
        }, signal);
    }
    transferBusinessAccountStars(business_connection_id, star_count, signal) {
        return this.raw.transferBusinessAccountStars({
            business_connection_id,
            star_count
        }, signal);
    }
    getBusinessAccountGifts(business_connection_id, other, signal) {
        return this.raw.getBusinessAccountGifts({
            business_connection_id,
            ...other
        }, signal);
    }
    convertGiftToStars(business_connection_id, owned_gift_id, signal) {
        return this.raw.convertGiftToStars({
            business_connection_id,
            owned_gift_id
        }, signal);
    }
    upgradeGift(business_connection_id, owned_gift_id, other, signal) {
        return this.raw.upgradeGift({
            business_connection_id,
            owned_gift_id,
            ...other
        }, signal);
    }
    transferGift(business_connection_id, owned_gift_id, new_owner_chat_id, star_count, signal) {
        return this.raw.transferGift({
            business_connection_id,
            owned_gift_id,
            new_owner_chat_id,
            star_count
        }, signal);
    }
    deleteBusinessAccountGift(business_connection_id, owned_gift_id, signal) {
        return this.raw.deleteBusinessAccountGift({
            business_connection_id,
            owned_gift_id
        }, signal);
    }
    postStory(business_connection_id, content, active_period, other, signal) {
        return this.raw.postStory({
            business_connection_id,
            content,
            active_period,
            ...other
        }, signal);
    }
    repostStory(business_connection_id, from_chat_id, from_story_id, active_period, other, signal) {
        return this.raw.repostStory({
            business_connection_id,
            from_chat_id,
            from_story_id,
            active_period,
            ...other
        }, signal);
    }
    editStory(business_connection_id, story_id, content, other, signal) {
        return this.raw.editStory({
            business_connection_id,
            story_id,
            content,
            ...other
        }, signal);
    }
    deleteStory(business_connection_id, story_id, signal) {
        return this.raw.deleteStory({
            business_connection_id,
            story_id
        }, signal);
    }
    sendSticker(chat_id, sticker, other, signal) {
        return this.raw.sendSticker({
            chat_id,
            sticker,
            ...other
        }, signal);
    }
    sendStickerEphemeralForCallback(callback_query_id, sticker, other, signal) {
        const ephemeral_message_parameters = {
            callback_query_id,
            ...other?.ephemeral_message_parameters ?? {}
        };
        return this.raw.sendSticker({
            sticker,
            ...other,
            ephemeral_message_parameters
        }, signal);
    }
    getStickerSet(name, signal) {
        return this.raw.getStickerSet({
            name
        }, signal);
    }
    getCustomEmojiStickers(custom_emoji_ids, signal) {
        return this.raw.getCustomEmojiStickers({
            custom_emoji_ids
        }, signal);
    }
    uploadStickerFile(user_id, sticker_format, sticker, signal) {
        return this.raw.uploadStickerFile({
            user_id,
            sticker_format,
            sticker
        }, signal);
    }
    createNewStickerSet(user_id, name, title, stickers, other, signal) {
        return this.raw.createNewStickerSet({
            user_id,
            name,
            title,
            stickers,
            ...other
        }, signal);
    }
    addStickerToSet(user_id, name, sticker, signal) {
        return this.raw.addStickerToSet({
            user_id,
            name,
            sticker
        }, signal);
    }
    setStickerPositionInSet(sticker, position, signal) {
        return this.raw.setStickerPositionInSet({
            sticker,
            position
        }, signal);
    }
    deleteStickerFromSet(sticker, signal) {
        return this.raw.deleteStickerFromSet({
            sticker
        }, signal);
    }
    replaceStickerInSet(user_id, name, old_sticker, sticker, signal) {
        return this.raw.replaceStickerInSet({
            user_id,
            name,
            old_sticker,
            sticker
        }, signal);
    }
    setStickerEmojiList(sticker, emoji_list, signal) {
        return this.raw.setStickerEmojiList({
            sticker,
            emoji_list
        }, signal);
    }
    setStickerKeywords(sticker, keywords, signal) {
        return this.raw.setStickerKeywords({
            sticker,
            keywords
        }, signal);
    }
    setStickerMaskPosition(sticker, mask_position, signal) {
        return this.raw.setStickerMaskPosition({
            sticker,
            mask_position
        }, signal);
    }
    setStickerSetTitle(name, title, signal) {
        return this.raw.setStickerSetTitle({
            name,
            title
        }, signal);
    }
    deleteStickerSet(name, signal) {
        return this.raw.deleteStickerSet({
            name
        }, signal);
    }
    setStickerSetThumbnail(name, user_id, thumbnail, format, signal) {
        return this.raw.setStickerSetThumbnail({
            name,
            user_id,
            thumbnail,
            format
        }, signal);
    }
    setCustomEmojiStickerSetThumbnail(name, custom_emoji_id, signal) {
        return this.raw.setCustomEmojiStickerSetThumbnail({
            name,
            custom_emoji_id
        }, signal);
    }
    getAvailableGifts(signal) {
        return this.raw.getAvailableGifts(signal);
    }
    sendGift(user_id, gift_id, other, signal) {
        return this.raw.sendGift({
            user_id,
            gift_id,
            ...other
        }, signal);
    }
    giftPremiumSubscription(user_id, month_count, star_count, other, signal) {
        return this.raw.giftPremiumSubscription({
            user_id,
            month_count,
            star_count,
            ...other
        }, signal);
    }
    sendGiftToChannel(chat_id, gift_id, other, signal) {
        return this.raw.sendGift({
            chat_id,
            gift_id,
            ...other
        }, signal);
    }
    answerInlineQuery(inline_query_id, results, other, signal) {
        return this.raw.answerInlineQuery({
            inline_query_id,
            results,
            ...other
        }, signal);
    }
    answerWebAppQuery(web_app_query_id, result, signal) {
        return this.raw.answerWebAppQuery({
            web_app_query_id,
            result
        }, signal);
    }
    savePreparedInlineMessage(user_id, result, other, signal) {
        return this.raw.savePreparedInlineMessage({
            user_id,
            result,
            ...other
        }, signal);
    }
    savePreparedKeyboardButton(user_id, button, signal) {
        return this.raw.savePreparedKeyboardButton({
            user_id,
            button
        }, signal);
    }
    sendInvoice(chat_id, title, description, payload, currency, prices, other, signal) {
        return this.raw.sendInvoice({
            chat_id,
            title,
            description,
            payload,
            currency,
            prices,
            ...other
        }, signal);
    }
    createInvoiceLink(title, description, payload, provider_token, currency, prices, other, signal) {
        return this.raw.createInvoiceLink({
            title,
            description,
            payload,
            provider_token,
            currency,
            prices,
            ...other
        }, signal);
    }
    answerShippingQuery(shipping_query_id, ok, other, signal) {
        return this.raw.answerShippingQuery({
            shipping_query_id,
            ok,
            ...other
        }, signal);
    }
    answerPreCheckoutQuery(pre_checkout_query_id, ok, other, signal) {
        return this.raw.answerPreCheckoutQuery({
            pre_checkout_query_id,
            ok,
            ...other
        }, signal);
    }
    getStarTransactions(other, signal) {
        return this.raw.getStarTransactions({
            ...other
        }, signal);
    }
    refundStarPayment(user_id, telegram_payment_charge_id, signal) {
        return this.raw.refundStarPayment({
            user_id,
            telegram_payment_charge_id
        }, signal);
    }
    editUserStarSubscription(user_id, telegram_payment_charge_id, is_canceled, signal) {
        return this.raw.editUserStarSubscription({
            user_id,
            telegram_payment_charge_id,
            is_canceled
        }, signal);
    }
    verifyUser(user_id, other, signal) {
        return this.raw.verifyUser({
            user_id,
            ...other
        }, signal);
    }
    verifyChat(chat_id, other, signal) {
        return this.raw.verifyChat({
            chat_id,
            ...other
        }, signal);
    }
    removeUserVerification(user_id, signal) {
        return this.raw.removeUserVerification({
            user_id
        }, signal);
    }
    removeChatVerification(chat_id, signal) {
        return this.raw.removeChatVerification({
            chat_id
        }, signal);
    }
    readBusinessMessage(business_connection_id, chat_id, message_id, signal) {
        return this.raw.readBusinessMessage({
            business_connection_id,
            chat_id,
            message_id
        }, signal);
    }
    setPassportDataErrors(user_id, errors, signal) {
        return this.raw.setPassportDataErrors({
            user_id,
            errors
        }, signal);
    }
    sendGame(chat_id, game_short_name, other, signal) {
        return this.raw.sendGame({
            chat_id,
            game_short_name,
            ...other
        }, signal);
    }
    setGameScore(chat_id, message_id, user_id, score, other, signal) {
        return this.raw.setGameScore({
            chat_id,
            message_id,
            user_id,
            score,
            ...other
        }, signal);
    }
    setGameScoreInline(inline_message_id, user_id, score, other, signal) {
        return this.raw.setGameScore({
            inline_message_id,
            user_id,
            score,
            ...other
        }, signal);
    }
    getGameHighScores(chat_id, message_id, user_id, signal) {
        return this.raw.getGameHighScores({
            chat_id,
            message_id,
            user_id
        }, signal);
    }
    getGameHighScoresInline(inline_message_id, user_id, signal) {
        return this.raw.getGameHighScores({
            inline_message_id,
            user_id
        }, signal);
    }
}
const debug2 = browser$1("grammy:bot");
const debugWarn = browser$1("grammy:warn");
const debugErr = browser$1("grammy:error");
const DEFAULT_UPDATE_TYPES = [
    "message",
    "edited_message",
    "channel_post",
    "edited_channel_post",
    "business_connection",
    "business_message",
    "edited_business_message",
    "deleted_business_messages",
    "guest_message",
    "stopped_message_generation",
    "inline_query",
    "chosen_inline_result",
    "callback_query",
    "widget_query",
    "shared_widget_query",
    "shipping_query",
    "pre_checkout_query",
    "purchased_paid_media",
    "poll",
    "poll_answer",
    "my_chat_member",
    "managed_bot",
    "chat_join_request",
    "chat_boost",
    "removed_chat_boost",
    "subscription"
];
class Bot extends Composer {
    token;
    pollingRunning;
    pollingAbortController;
    lastTriedUpdateId;
    api;
    me;
    mePromise;
    clientConfig;
    ContextConstructor;
    observedUpdateTypes;
    errorHandler;
    constructor(token, config){
        super();
        this.token = token;
        this.pollingRunning = false;
        this.lastTriedUpdateId = 0;
        this.observedUpdateTypes = new Set();
        this.errorHandler = async (err)=>{
            console.error("Error in middleware while handling update", err.ctx?.update?.update_id, err.error);
            console.error("No error handler was set!");
            console.error("Set your own error handler with `bot.catch = ...`");
            if (this.pollingRunning) {
                console.error("Stopping bot");
                await this.stop();
            }
            throw err;
        };
        if (!token) throw new Error("Empty token!");
        this.me = config?.botInfo;
        this.clientConfig = config?.client;
        this.ContextConstructor = config?.ContextConstructor ?? Context;
        this.api = new Api(token, this.clientConfig);
    }
    set botInfo(botInfo) {
        this.me = botInfo;
    }
    get botInfo() {
        if (this.me === undefined) {
            throw new Error("Bot information unavailable! Make sure to call `await bot.init()` before accessing `bot.botInfo`!");
        }
        return this.me;
    }
    on(filter, ...middleware) {
        for (const [u] of parse(filter).flatMap(preprocess)){
            this.observedUpdateTypes.add(u);
        }
        return super.on(filter, ...middleware);
    }
    reaction(reaction, ...middleware) {
        this.observedUpdateTypes.add("message_reaction");
        return super.reaction(reaction, ...middleware);
    }
    isInited() {
        return this.me !== undefined;
    }
    async init(signal) {
        if (!this.isInited()) {
            debug2("Initializing bot");
            this.mePromise ??= withRetries(()=>this.api.getMe(signal), signal);
            let me;
            try {
                me = await this.mePromise;
            } finally{
                this.mePromise = undefined;
            }
            if (this.me === undefined) this.me = me;
            else debug2("Bot info was set by now, will not overwrite");
        }
        debug2(`I am ${this.me.username}!`);
    }
    async handleUpdates(updates) {
        for (const update of updates){
            this.lastTriedUpdateId = update.update_id;
            try {
                await this.handleUpdate(update);
            } catch (err) {
                if (err instanceof BotError) {
                    await this.errorHandler(err);
                } else {
                    console.error("FATAL: grammY unable to handle:", err);
                    throw err;
                }
            }
        }
    }
    async handleUpdate(update, webhookReplyEnvelope) {
        if (this.me === undefined) {
            throw new Error("Bot not initialized! Either call `await bot.init()`, \
or directly set the `botInfo` option in the `Bot` constructor to specify \
a known bot info object.");
        }
        debug2(`Processing update ${update.update_id}`);
        const api = new Api(this.token, this.clientConfig, webhookReplyEnvelope);
        const t = this.api.config.installedTransformers();
        if (t.length > 0) api.config.use(...t);
        const ctx = new this.ContextConstructor(update, api, this.me);
        try {
            await run(this.middleware(), ctx);
        } catch (err) {
            debugErr(`Error in middleware for update ${update.update_id}`);
            throw new BotError(err, ctx);
        }
    }
    async start(options) {
        const setup = [];
        if (!this.isInited()) {
            setup.push(this.init(this.pollingAbortController?.signal));
        }
        if (this.pollingRunning) {
            await Promise.all(setup);
            debug2("Simple long polling already running!");
            return;
        }
        this.pollingRunning = true;
        this.pollingAbortController = new AbortController();
        setup.push(withRetries(async ()=>{
            await this.api.deleteWebhook({
                drop_pending_updates: options?.drop_pending_updates
            }, this.pollingAbortController?.signal);
        }, this.pollingAbortController?.signal));
        try {
            await Promise.all(setup);
            await options?.onStart?.(this.botInfo);
        } catch (err) {
            this.pollingRunning = false;
            this.pollingAbortController = undefined;
            throw err;
        }
        if (!this.pollingRunning) return;
        validateAllowedUpdates(this.observedUpdateTypes, options?.allowed_updates);
        this.use = noUseFunction;
        debug2("Starting simple long polling");
        await this.loop(options);
        debug2("Middleware is done running");
    }
    async stop() {
        if (this.pollingRunning) {
            debug2("Stopping bot, saving update offset");
            this.pollingRunning = false;
            this.pollingAbortController?.abort();
            const offset = this.lastTriedUpdateId + 1;
            await this.api.getUpdates({
                offset,
                limit: 1
            }).finally(()=>this.pollingAbortController = undefined);
        } else {
            debug2("Bot is not running!");
        }
    }
    isRunning() {
        return this.pollingRunning;
    }
    catch(errorHandler) {
        this.errorHandler = errorHandler;
    }
    async loop(options) {
        const limit = options?.limit;
        const timeout = options?.timeout ?? 30;
        let allowed_updates = options?.allowed_updates ?? [];
        try {
            while(this.pollingRunning){
                const updates = await this.fetchUpdates({
                    limit,
                    timeout,
                    allowed_updates
                });
                if (updates === undefined) break;
                await this.handleUpdates(updates);
                allowed_updates = undefined;
            }
        } finally{
            this.pollingRunning = false;
        }
    }
    async fetchUpdates({ limit, timeout, allowed_updates }) {
        const offset = this.lastTriedUpdateId + 1;
        let updates = undefined;
        do {
            try {
                updates = await this.api.getUpdates({
                    offset,
                    limit,
                    timeout,
                    allowed_updates
                }, this.pollingAbortController?.signal);
            } catch (error) {
                await this.handlePollingError(error);
            }
        }while (updates === undefined && this.pollingRunning)
        return updates;
    }
    async handlePollingError(error) {
        if (!this.pollingRunning) {
            debug2("Pending getUpdates request cancelled");
            return;
        }
        let sleepSeconds = 3;
        if (error instanceof GrammyError) {
            debugErr(error.message);
            if (error.error_code === 401 || error.error_code === 409) {
                throw error;
            } else if (error.error_code === 429) {
                debugErr("Bot API server is closing.");
                sleepSeconds = error.parameters.retry_after ?? sleepSeconds;
            }
        } else debugErr(error);
        debugErr(`Call to getUpdates failed, retrying in ${sleepSeconds} seconds ...`);
        await sleep(1000 * sleepSeconds);
    }
}
async function withRetries(task, signal) {
    const INITIAL_DELAY = 50;
    let lastDelay = 50;
    async function handleError(error) {
        let delay = false;
        let strategy = "rethrow";
        if (error instanceof HttpError) {
            delay = true;
            strategy = "retry";
        } else if (error instanceof GrammyError) {
            if (error.error_code >= 500) {
                delay = true;
                strategy = "retry";
            } else if (error.error_code === 429) {
                const retryAfterSeconds = error.parameters.retry_after;
                if (typeof retryAfterSeconds === "number") {
                    await sleep(1000 * retryAfterSeconds, signal);
                    lastDelay = INITIAL_DELAY;
                } else {
                    delay = true;
                }
                strategy = "retry";
            }
        }
        if (delay) {
            if (lastDelay !== 50) {
                await sleep(lastDelay, signal);
            }
            const TWENTY_MINUTES = 20 * 60 * 1000;
            lastDelay = Math.min(TWENTY_MINUTES, 2 * lastDelay);
        }
        return strategy;
    }
    let result = {
        ok: false
    };
    while(!result.ok){
        try {
            result = {
                ok: true,
                value: await task()
            };
        } catch (error) {
            debugErr(error);
            const strategy = await handleError(error);
            switch(strategy){
                case "retry":
                    continue;
                case "rethrow":
                    throw error;
            }
        }
    }
    return result.value;
}
async function sleep(milliseconds, signal) {
    let handle;
    let reject;
    function abort() {
        reject?.(new Error("Aborted delay"));
        if (handle !== undefined) clearTimeout(handle);
    }
    try {
        await new Promise((res, rej)=>{
            reject = rej;
            if (signal?.aborted) {
                abort();
                return;
            }
            signal?.addEventListener("abort", abort);
            handle = setTimeout(res, milliseconds);
        });
    } finally{
        signal?.removeEventListener("abort", abort);
    }
}
function validateAllowedUpdates(updates, allowed = DEFAULT_UPDATE_TYPES) {
    const impossible = Array.from(updates).filter((u)=>!allowed.includes(u));
    if (impossible.length > 0) {
        debugWarn(`You registered listeners for the following update types, \
but you did not specify them in \`allowed_updates\` \
so they may not be received: ${impossible.map((u)=>`'${u}'`).join(", ")}`);
    }
}
function noUseFunction() {
    throw new Error(`It looks like you are registering more listeners \
on your bot from within other listeners! This means that every time your bot \
handles a message like this one, new listeners will be added. This list grows until \
your machine crashes, so grammY throws this error to tell you that you should \
probably do things a bit differently. If you're unsure how to resolve this problem, \
you can ask in the group chat: https://telegram.me/grammyjs

On the other hand, if you actually know what you're doing and you do need to install \
further middleware while your bot is running, consider installing a composer \
instance on your bot, and in turn augment the composer after the fact. This way, \
you can circumvent this protection against memory leaks.`);
}
const ALL_UPDATE_TYPES = [
    ...DEFAULT_UPDATE_TYPES,
    "chat_member",
    "message_reaction",
    "message_reaction_count"
];
const ALL_CHAT_PERMISSIONS = {
    can_send_messages: true,
    can_send_audios: true,
    can_send_documents: true,
    can_send_photos: true,
    can_send_videos: true,
    can_send_video_notes: true,
    can_send_voice_notes: true,
    can_send_polls: true,
    can_send_other_messages: true,
    can_add_web_page_previews: true,
    can_react_to_messages: true,
    can_change_info: true,
    can_invite_users: true,
    can_edit_tag: true,
    can_pin_messages: true,
    can_manage_topics: true
};
const API_CONSTANTS = {
    DEFAULT_UPDATE_TYPES,
    ALL_UPDATE_TYPES,
    ALL_CHAT_PERMISSIONS
};
Object.freeze(API_CONSTANTS);

function inputMessage(queryTemplate) {
    return {
        ...queryTemplate,
        ...inputMessageMethods(queryTemplate)
    };
}
function inputMessageMethods(queryTemplate) {
    return {
        text (message_text, options = {}) {
            const content = {
                message_text,
                ...options
            };
            return {
                ...queryTemplate,
                input_message_content: content
            };
        },
        rich (rich_message, options = {}) {
            const content = {
                rich_message,
                ...options
            };
            return {
                ...queryTemplate,
                input_message_content: content
            };
        },
        location (latitude, longitude, options = {}) {
            const content = {
                latitude,
                longitude,
                ...options
            };
            return {
                ...queryTemplate,
                input_message_content: content
            };
        },
        venue (title, latitude, longitude, address, options) {
            const content = {
                title,
                latitude,
                longitude,
                address,
                ...options
            };
            return {
                ...queryTemplate,
                input_message_content: content
            };
        },
        contact (first_name, phone_number, options = {}) {
            const content = {
                first_name,
                phone_number,
                ...options
            };
            return {
                ...queryTemplate,
                input_message_content: content
            };
        },
        invoice (title, description, payload, provider_token, currency, prices, options = {}) {
            const content = {
                title,
                description,
                payload,
                provider_token,
                currency,
                prices,
                ...options
            };
            return {
                ...queryTemplate,
                input_message_content: content
            };
        },
        widget (html, options = {}) {
            const content = {
                html,
                ...options
            };
            return {
                ...queryTemplate,
                input_message_content: content
            };
        },
        sharedWidget (widget_id, options = {}) {
            const content = {
                widget_id,
                ...options
            };
            return {
                ...queryTemplate,
                input_message_content: content
            };
        }
    };
}
const InlineQueryResultBuilder = {
    article (id, title, options = {}) {
        return inputMessageMethods({
            type: "article",
            id,
            title,
            ...options
        });
    },
    audio (id, title, audio_url, options = {}) {
        return inputMessage({
            type: "audio",
            id,
            title,
            audio_url: typeof audio_url === "string" ? audio_url : audio_url.href,
            ...options
        });
    },
    audioCached (id, audio_file_id, options = {}) {
        return inputMessage({
            type: "audio",
            id,
            audio_file_id,
            ...options
        });
    },
    contact (id, phone_number, first_name, options = {}) {
        return inputMessage({
            type: "contact",
            id,
            phone_number,
            first_name,
            ...options
        });
    },
    documentPdf (id, title, document_url, options = {}) {
        return inputMessage({
            type: "document",
            mime_type: "application/pdf",
            id,
            title,
            document_url: typeof document_url === "string" ? document_url : document_url.href,
            ...options
        });
    },
    documentZip (id, title, document_url, options = {}) {
        return inputMessage({
            type: "document",
            mime_type: "application/zip",
            id,
            title,
            document_url: typeof document_url === "string" ? document_url : document_url.href,
            ...options
        });
    },
    documentCached (id, title, document_file_id, options = {}) {
        return inputMessage({
            type: "document",
            id,
            title,
            document_file_id,
            ...options
        });
    },
    game (id, game_short_name, options = {}) {
        return {
            type: "game",
            id,
            game_short_name,
            ...options
        };
    },
    gif (id, gif_url, thumbnail_url, options = {}) {
        return inputMessage({
            type: "gif",
            id,
            gif_url: typeof gif_url === "string" ? gif_url : gif_url.href,
            thumbnail_url: typeof thumbnail_url === "string" ? thumbnail_url : thumbnail_url.href,
            ...options
        });
    },
    gifCached (id, gif_file_id, options = {}) {
        return inputMessage({
            type: "gif",
            id,
            gif_file_id,
            ...options
        });
    },
    location (id, title, latitude, longitude, options = {}) {
        return inputMessage({
            type: "location",
            id,
            title,
            latitude,
            longitude,
            ...options
        });
    },
    mpeg4gif (id, mpeg4_url, thumbnail_url, options = {}) {
        return inputMessage({
            type: "mpeg4_gif",
            id,
            mpeg4_url: typeof mpeg4_url === "string" ? mpeg4_url : mpeg4_url.href,
            thumbnail_url: typeof thumbnail_url === "string" ? thumbnail_url : thumbnail_url.href,
            ...options
        });
    },
    mpeg4gifCached (id, mpeg4_file_id, options = {}) {
        return inputMessage({
            type: "mpeg4_gif",
            id,
            mpeg4_file_id,
            ...options
        });
    },
    photo (id, photo_url, options = {}) {
        const photoUrl = typeof photo_url === "string" ? photo_url : photo_url.href;
        return inputMessage({
            type: "photo",
            id,
            photo_url: photoUrl,
            thumbnail_url: photoUrl,
            ...options
        });
    },
    photoCached (id, photo_file_id, options = {}) {
        return inputMessage({
            type: "photo",
            id,
            photo_file_id,
            ...options
        });
    },
    stickerCached (id, sticker_file_id, options = {}) {
        return inputMessage({
            type: "sticker",
            id,
            sticker_file_id,
            ...options
        });
    },
    venue (id, title, latitude, longitude, address, options = {}) {
        return inputMessage({
            type: "venue",
            id,
            title,
            latitude,
            longitude,
            address,
            ...options
        });
    },
    videoHtml (id, title, video_url, thumbnail_url, options = {}) {
        return inputMessageMethods({
            type: "video",
            mime_type: "text/html",
            id,
            title,
            video_url: typeof video_url === "string" ? video_url : video_url.href,
            thumbnail_url: typeof thumbnail_url === "string" ? thumbnail_url : thumbnail_url.href,
            ...options
        });
    },
    videoMp4 (id, title, video_url, thumbnail_url, options = {}) {
        return inputMessage({
            type: "video",
            mime_type: "video/mp4",
            id,
            title,
            video_url: typeof video_url === "string" ? video_url : video_url.href,
            thumbnail_url: typeof thumbnail_url === "string" ? thumbnail_url : thumbnail_url.href,
            ...options
        });
    },
    videoCached (id, title, video_file_id, options = {}) {
        return inputMessage({
            type: "video",
            id,
            title,
            video_file_id,
            ...options
        });
    },
    voice (id, title, voice_url, options = {}) {
        return inputMessage({
            type: "voice",
            id,
            title,
            voice_url: typeof voice_url === "string" ? voice_url : voice_url.href,
            ...options
        });
    },
    voiceCached (id, title, voice_file_id, options = {}) {
        return inputMessage({
            type: "voice",
            id,
            title,
            voice_file_id,
            ...options
        });
    }
};

const InputMediaBuilder = {
    photo (media, options = {}) {
        return {
            type: "photo",
            media,
            ...options
        };
    },
    video (media, options = {}) {
        return {
            type: "video",
            media,
            ...options
        };
    },
    animation (media, options = {}) {
        return {
            type: "animation",
            media,
            ...options
        };
    },
    audio (media, options = {}) {
        return {
            type: "audio",
            media,
            ...options
        };
    },
    document (media, options = {}) {
        return {
            type: "document",
            media,
            ...options
        };
    }
};

class Keyboard {
    keyboard;
    is_persistent;
    selective;
    one_time_keyboard;
    resize_keyboard;
    input_field_placeholder;
    force_reply;
    constructor(keyboard = [
        []
    ]){
        this.keyboard = keyboard;
    }
    add(...buttons) {
        this.keyboard[this.keyboard.length - 1]?.push(...buttons);
        return this;
    }
    row(...buttons) {
        this.keyboard.push(buttons);
        return this;
    }
    text(text, options) {
        return this.add(Keyboard.text(text, options));
    }
    static text(text, options) {
        return typeof options === "string" ? {
            text,
            style: options
        } : {
            text,
            ...options
        };
    }
    requestUsers(text, requestId, options = {}) {
        return this.add(Keyboard.requestUsers(text, requestId, options));
    }
    static requestUsers(text, requestId, options = {}) {
        const request_users = {
            request_id: requestId,
            ...options
        };
        return typeof text === "string" ? {
            text,
            request_users
        } : {
            ...text,
            request_users
        };
    }
    requestChat(text, requestId, options = {
        chat_is_channel: false
    }) {
        return this.add(Keyboard.requestChat(text, requestId, options));
    }
    static requestChat(text, requestId, options = {
        chat_is_channel: false
    }) {
        const request_chat = {
            request_id: requestId,
            ...options
        };
        return typeof text === "string" ? {
            text,
            request_chat
        } : {
            ...text,
            request_chat
        };
    }
    requestContact(text) {
        return this.add(Keyboard.requestContact(text));
    }
    static requestContact(text) {
        return typeof text === "string" ? {
            text,
            request_contact: true
        } : {
            ...text,
            request_contact: true
        };
    }
    requestLocation(text) {
        return this.add(Keyboard.requestLocation(text));
    }
    static requestLocation(text) {
        return typeof text === "string" ? {
            text,
            request_location: true
        } : {
            ...text,
            request_location: true
        };
    }
    requestPoll(text, type) {
        return this.add(Keyboard.requestPoll(text, type));
    }
    static requestPoll(text, type) {
        const request_poll = {
            type
        };
        return typeof text === "string" ? {
            text,
            request_poll
        } : {
            ...text,
            request_poll
        };
    }
    requestManagedBot(text, requestId, options = {}) {
        return this.add(Keyboard.requestManagedBot(text, requestId, options));
    }
    static requestManagedBot(text, requestId, options = {}) {
        const request_managed_bot = {
            request_id: requestId,
            ...options
        };
        return typeof text === "string" ? {
            text,
            request_managed_bot
        } : {
            ...text,
            request_managed_bot
        };
    }
    webApp(text, url) {
        return this.add(Keyboard.webApp(text, url));
    }
    static webApp(text, url) {
        const web_app = {
            url
        };
        return typeof text === "string" ? {
            text,
            web_app
        } : {
            ...text,
            web_app
        };
    }
    style(style) {
        const rows = this.keyboard.length;
        if (rows === 0) {
            throw new Error("Need to add a button before applying a style!");
        }
        const lastRow = this.keyboard[rows - 1];
        const cols = lastRow.length;
        if (cols === 0) {
            throw new Error("Need to add a button before applying a style!");
        }
        let lastButton = lastRow[cols - 1];
        if (typeof lastButton === "string") {
            lastButton = {
                text: lastButton
            };
            lastRow[cols - 1] = lastButton;
        }
        lastButton.style = style;
        return this;
    }
    danger() {
        return this.style("danger");
    }
    success() {
        return this.style("success");
    }
    primary() {
        return this.style("primary");
    }
    icon(icon) {
        const rows = this.keyboard.length;
        if (rows === 0) {
            throw new Error("Need to add a button before adding an icon!");
        }
        const lastRow = this.keyboard[rows - 1];
        const cols = lastRow.length;
        if (cols === 0) {
            throw new Error("Need to add a button before adding an icon!");
        }
        let lastButton = lastRow[cols - 1];
        if (typeof lastButton === "string") {
            lastButton = {
                text: lastButton
            };
            lastRow[cols - 1] = lastButton;
        }
        lastButton.icon_custom_emoji_id = icon;
        return this;
    }
    persistent(isEnabled = true) {
        this.is_persistent = isEnabled;
        return this;
    }
    selected(isEnabled = true) {
        this.selective = isEnabled;
        return this;
    }
    oneTime(isEnabled = true) {
        this.one_time_keyboard = isEnabled;
        return this;
    }
    resized(isEnabled = true) {
        this.resize_keyboard = isEnabled;
        return this;
    }
    placeholder(value) {
        this.input_field_placeholder = value;
        return this;
    }
    forceReply(isEnabled = true) {
        this.force_reply = isEnabled;
        return this;
    }
    toTransposed() {
        const original = this.keyboard;
        const transposed = transpose(original);
        return this.clone(transposed);
    }
    toFlowed(columns, options = {}) {
        const original = this.keyboard;
        const flowed = reflow(original, columns, options);
        return this.clone(flowed);
    }
    clone(keyboard = this.keyboard) {
        const clone = new Keyboard(keyboard.map((row)=>row.slice()));
        clone.is_persistent = this.is_persistent;
        clone.selective = this.selective;
        clone.one_time_keyboard = this.one_time_keyboard;
        clone.resize_keyboard = this.resize_keyboard;
        clone.input_field_placeholder = this.input_field_placeholder;
        clone.force_reply = this.force_reply;
        return clone;
    }
    append(...sources) {
        for (const source of sources){
            const keyboard = Keyboard.from(source);
            this.keyboard.push(...keyboard.keyboard.map((row)=>row.slice()));
        }
        return this;
    }
    build() {
        return this.keyboard;
    }
    static from(source) {
        if (source instanceof Keyboard) return source.clone();
        function toButton(btn) {
            return typeof btn === "string" ? Keyboard.text(btn) : btn;
        }
        return new Keyboard(source.map((row)=>row.map(toButton)));
    }
}
class InlineKeyboard {
    inline_keyboard;
    force_reply;
    constructor(inline_keyboard = [
        []
    ]){
        this.inline_keyboard = inline_keyboard;
    }
    add(...buttons) {
        this.inline_keyboard[this.inline_keyboard.length - 1]?.push(...buttons);
        return this;
    }
    row(...buttons) {
        this.inline_keyboard.push(buttons);
        return this;
    }
    url(text, url) {
        return this.add(InlineKeyboard.url(text, url));
    }
    static url(text, url) {
        return typeof text === "string" ? {
            text,
            url
        } : {
            ...text,
            url
        };
    }
    text(text, data = typeof text === "string" ? text : text.text) {
        return this.add(InlineKeyboard.text(text, data));
    }
    static text(text, data = typeof text === "string" ? text : text.text) {
        return typeof text === "string" ? {
            text,
            callback_data: data
        } : {
            ...text,
            callback_data: data
        };
    }
    webApp(text, url) {
        return this.add(InlineKeyboard.webApp(text, url));
    }
    static webApp(text, url) {
        const web_app = typeof url === "string" ? {
            url
        } : url;
        return typeof text === "string" ? {
            text,
            web_app
        } : {
            ...text,
            web_app
        };
    }
    login(text, loginUrl) {
        return this.add(InlineKeyboard.login(text, loginUrl));
    }
    static login(text, loginUrl) {
        const login_url = typeof loginUrl === "string" ? {
            url: loginUrl
        } : loginUrl;
        return typeof text === "string" ? {
            text,
            login_url
        } : {
            ...text,
            login_url
        };
    }
    disabled(text) {
        return this.add(InlineKeyboard.disabled(text));
    }
    static disabled(text) {
        return typeof text === "string" ? {
            text,
            disabled: {}
        } : {
            ...text,
            disabled: {}
        };
    }
    switchInline(text, query = "") {
        return this.add(InlineKeyboard.switchInline(text, query));
    }
    static switchInline(text, query = "") {
        return typeof text === "string" ? {
            text,
            switch_inline_query: query
        } : {
            ...text,
            switch_inline_query: query
        };
    }
    switchInlineCurrent(text, query = "") {
        return this.add(InlineKeyboard.switchInlineCurrent(text, query));
    }
    static switchInlineCurrent(text, query = "") {
        return typeof text === "string" ? {
            text,
            switch_inline_query_current_chat: query
        } : {
            ...text,
            switch_inline_query_current_chat: query
        };
    }
    switchInlineChosen(text, query = {}) {
        return this.add(InlineKeyboard.switchInlineChosen(text, query));
    }
    static switchInlineChosen(text, query = {}) {
        return typeof text === "string" ? {
            text,
            switch_inline_query_chosen_chat: query
        } : {
            ...text,
            switch_inline_query_chosen_chat: query
        };
    }
    copyText(text, copyText) {
        return this.add(InlineKeyboard.copyText(text, copyText));
    }
    static copyText(text, copyText) {
        const copy_text = typeof copyText === "string" ? {
            text: copyText
        } : copyText;
        return typeof text === "string" ? {
            text,
            copy_text
        } : {
            ...text,
            copy_text
        };
    }
    game(text) {
        return this.add(InlineKeyboard.game(text));
    }
    static game(text) {
        const callback_game = {};
        return typeof text === "string" ? {
            text,
            callback_game
        } : {
            ...text,
            callback_game
        };
    }
    pay(text) {
        return this.add(InlineKeyboard.pay(text));
    }
    static pay(text) {
        return typeof text === "string" ? {
            text,
            pay: true
        } : {
            ...text,
            pay: true
        };
    }
    style(style) {
        const rows = this.inline_keyboard.length;
        if (rows === 0) {
            throw new Error("Need to add a button before applying a style!");
        }
        const lastRow = this.inline_keyboard[rows - 1];
        const cols = lastRow.length;
        if (cols === 0) {
            throw new Error("Need to add a button before applying a style!");
        }
        lastRow[cols - 1].style = style;
        return this;
    }
    danger() {
        return this.style("danger");
    }
    success() {
        return this.style("success");
    }
    primary() {
        return this.style("primary");
    }
    icon(icon) {
        const rows = this.inline_keyboard.length;
        if (rows === 0) {
            throw new Error("Need to add a button before adding an icon!");
        }
        const lastRow = this.inline_keyboard[rows - 1];
        const cols = lastRow.length;
        if (cols === 0) {
            throw new Error("Need to add a button before adding an icon!");
        }
        lastRow[cols - 1].icon_custom_emoji_id = icon;
        return this;
    }
    forceReply(isEnabled = true) {
        this.force_reply = isEnabled;
        return this;
    }
    toTransposed() {
        const original = this.inline_keyboard;
        const transposed = transpose(original);
        return this.clone(transposed);
    }
    toFlowed(columns, options = {}) {
        const original = this.inline_keyboard;
        const flowed = reflow(original, columns, options);
        return this.clone(flowed);
    }
    clone(inline_keyboard = this.inline_keyboard) {
        const clone = new InlineKeyboard(inline_keyboard.map((row)=>row.slice()));
        clone.force_reply = this.force_reply;
        return clone;
    }
    append(...sources) {
        for (const source of sources){
            const keyboard = InlineKeyboard.from(source);
            this.inline_keyboard.push(...keyboard.inline_keyboard.map((row)=>row.slice()));
        }
        return this;
    }
    static from(source) {
        if (source instanceof InlineKeyboard) return source.clone();
        return new InlineKeyboard(source.map((row)=>row.slice()));
    }
}
function transpose(grid) {
    const transposed = [];
    for(let i = 0; i < grid.length; i++){
        const row = grid[i];
        for(let j = 0; j < row.length; j++){
            const button = row[j];
            (transposed[j] ??= []).push(button);
        }
    }
    return transposed;
}
function reflow(grid, columns, { fillLastRow = false }) {
    let first = columns;
    if (fillLastRow) {
        const buttonCount = grid.map((row)=>row.length).reduce((a, b)=>a + b, 0);
        first = buttonCount % columns;
    }
    const reflowed = [];
    for (const row of grid){
        for (const button of row){
            const at = Math.max(0, reflowed.length - 1);
            const max = at === 0 ? first : columns;
            let next = reflowed[at] ??= [];
            if (next.length === max) {
                next = [];
                reflowed.push(next);
            }
            next.push(button);
        }
    }
    return reflowed;
}


const debug3 = browser$1("grammy:session");
function session(options = {}) {
    return options.type === "multi" ? strictMultiSession(options) : strictSingleSession(options);
}
function strictSingleSession(options) {
    const { initial, storage, getSessionKey, custom } = fillDefaults(options);
    return async (ctx, next)=>{
        const propSession = new PropertySession(storage, ctx, "session", initial);
        const key = await getSessionKey(ctx);
        await propSession.init(key, {
            custom,
            lazy: false
        });
        await next();
        await propSession.finish();
    };
}
function strictMultiSession(options) {
    const props = Object.keys(options).filter((k)=>k !== "type");
    const defaults = Object.fromEntries(props.map((prop)=>[
            prop,
            fillDefaults(options[prop])
        ]));
    return async (ctx, next)=>{
        ctx.session = {};
        const propSessions = await Promise.all(props.map(async (prop)=>{
            const { initial, storage, getSessionKey, custom } = defaults[prop];
            const s = new PropertySession(storage, ctx.session, prop, initial);
            const key = await getSessionKey(ctx);
            await s.init(key, {
                custom,
                lazy: false
            });
            return s;
        }));
        await next();
        if (ctx.session == null) propSessions.forEach((s)=>s.delete());
        await Promise.all(propSessions.map((s)=>s.finish()));
    };
}
function lazySession(options = {}) {
    if (options.type !== undefined && options.type !== "single") {
        throw new Error("Cannot use lazy multi sessions!");
    }
    const { initial, storage, getSessionKey, custom } = fillDefaults(options);
    return async (ctx, next)=>{
        const propSession = new PropertySession(storage, ctx, "session", initial);
        const key = await getSessionKey(ctx);
        await propSession.init(key, {
            custom,
            lazy: true
        });
        await next();
        await propSession.finish();
    };
}
class PropertySession {
    storage;
    obj;
    prop;
    initial;
    key;
    value;
    promise;
    fetching;
    read;
    wrote;
    constructor(storage, obj, prop, initial){
        this.storage = storage;
        this.obj = obj;
        this.prop = prop;
        this.initial = initial;
        this.fetching = false;
        this.read = false;
        this.wrote = false;
    }
    load() {
        if (this.key === undefined) {
            return;
        }
        if (this.wrote) {
            return;
        }
        if (this.promise === undefined) {
            this.fetching = true;
            this.promise = Promise.resolve(this.storage.read(this.key)).then((val)=>{
                this.fetching = false;
                if (this.wrote) {
                    return this.value;
                }
                if (val !== undefined) {
                    this.value = val;
                    return val;
                }
                val = this.initial?.();
                if (val !== undefined) {
                    this.wrote = true;
                    this.value = val;
                }
                return val;
            });
        }
        return this.promise;
    }
    async init(key, opts) {
        this.key = key;
        if (!opts.lazy) await this.load();
        Object.defineProperty(this.obj, this.prop, {
            enumerable: true,
            get: ()=>{
                if (key === undefined) {
                    const msg = undef("access", opts);
                    throw new Error(msg);
                }
                this.read = true;
                if (!opts.lazy || this.wrote) return this.value;
                this.load();
                return this.fetching ? this.promise : this.value;
            },
            set: (v)=>{
                if (key === undefined) {
                    const msg = undef("assign", opts);
                    throw new Error(msg);
                }
                this.wrote = true;
                this.fetching = false;
                this.value = v;
            }
        });
    }
    delete() {
        Object.assign(this.obj, {
            [this.prop]: undefined
        });
    }
    async finish() {
        if (this.key !== undefined) {
            if (this.read) await this.load();
            if (this.read || this.wrote) {
                const value = await this.value;
                if (value == null) await this.storage.delete(this.key);
                else await this.storage.write(this.key, value);
            }
        }
    }
}
function fillDefaults(opts = {}) {
    let { prefix = "", getSessionKey = defaultGetSessionKey, initial, storage } = opts;
    if (storage == null) {
        debug3("Storing session data in memory, all data will be lost when the bot restarts.");
        storage = new MemorySessionStorage();
    }
    const custom = getSessionKey !== defaultGetSessionKey;
    return {
        initial,
        storage,
        getSessionKey: async (ctx)=>{
            const key = await getSessionKey(ctx);
            return key === undefined ? undefined : prefix + key;
        },
        custom
    };
}
function defaultGetSessionKey(ctx) {
    return ctx.chatId?.toString();
}
function undef(op, opts) {
    const { lazy = false, custom } = opts;
    const reason = custom ? "the custom `getSessionKey` function returned undefined for this update" : "this update does not belong to a chat, so the session key is undefined";
    return `Cannot ${op} ${lazy ? "lazy " : ""}session data because ${reason}!`;
}
function isEnhance(value) {
    return value === undefined || typeof value === "object" && value !== null && "__d" in value;
}
function enhanceStorage(options) {
    let { storage, millisecondsToLive, migrations } = options;
    storage = compatStorage(storage);
    if (millisecondsToLive !== undefined) {
        storage = timeoutStorage(storage, millisecondsToLive);
    }
    if (migrations !== undefined) {
        storage = migrationStorage(storage, migrations);
    }
    return wrapStorage(storage);
}
function compatStorage(storage) {
    return {
        read: async (k)=>{
            const v = await storage.read(k);
            return isEnhance(v) ? v : {
                __d: v
            };
        },
        write: (k, v)=>storage.write(k, v),
        delete: (k)=>storage.delete(k)
    };
}
function timeoutStorage(storage, millisecondsToLive) {
    const ttlStorage = {
        read: async (k)=>{
            const value = await storage.read(k);
            if (value === undefined) return undefined;
            if (value.e === undefined) {
                await ttlStorage.write(k, value);
                return value;
            }
            if (value.e < Date.now()) {
                await ttlStorage.delete(k);
                return undefined;
            }
            return value;
        },
        write: async (k, v)=>{
            v.e = addExpiryDate(v, millisecondsToLive).expires;
            await storage.write(k, v);
        },
        delete: (k)=>storage.delete(k)
    };
    return ttlStorage;
}
function migrationStorage(storage, migrations) {
    const versions = Object.keys(migrations).map((v)=>parseInt(v)).sort((a, b)=>a - b);
    const count = versions.length;
    if (count === 0) throw new Error("No migrations given!");
    const earliest = versions[0];
    const last = count - 1;
    const latest = versions[last];
    const index = new Map();
    versions.forEach((v, i)=>index.set(v, i));
    function nextAfter(current) {
        let i = last;
        while(current <= versions[i])i--;
        return i;
    }
    return {
        read: async (k)=>{
            const val = await storage.read(k);
            if (val === undefined) return val;
            let { __d: value, v: current = earliest - 1 } = val;
            let i = 1 + (index.get(current) ?? nextAfter(current));
            for(; i < count; i++)value = migrations[versions[i]](value);
            return {
                ...val,
                v: latest,
                __d: value
            };
        },
        write: (k, v)=>storage.write(k, {
                v: latest,
                ...v
            }),
        delete: (k)=>storage.delete(k)
    };
}
function wrapStorage(storage) {
    return {
        read: (k)=>Promise.resolve(storage.read(k)).then((v)=>v?.__d),
        write: (k, v)=>storage.write(k, {
                __d: v
            }),
        delete: (k)=>storage.delete(k)
    };
}
class MemorySessionStorage {
    timeToLive;
    storage;
    constructor(timeToLive){
        this.timeToLive = timeToLive;
        this.storage = new Map();
    }
    read(key) {
        const value = this.storage.get(key);
        if (value === undefined) return undefined;
        if (value.expires !== undefined && value.expires < Date.now()) {
            this.delete(key);
            return undefined;
        }
        return value.session;
    }
    readAll() {
        return this.readAllValues();
    }
    readAllKeys() {
        return Array.from(this.storage.keys());
    }
    readAllValues() {
        return Array.from(this.storage.keys()).map((key)=>this.read(key)).filter((value)=>value !== undefined);
    }
    readAllEntries() {
        return Array.from(this.storage.keys()).map((key)=>[
                key,
                this.read(key)
            ]).filter((pair)=>pair[1] !== undefined);
    }
    has(key) {
        return this.storage.has(key);
    }
    write(key, value) {
        this.storage.set(key, addExpiryDate(value, this.timeToLive));
    }
    delete(key) {
        this.storage.delete(key);
    }
}
function addExpiryDate(value, ttl) {
    if (ttl !== undefined && ttl < Infinity) {
        const now = Date.now();
        return {
            session: value,
            expires: now + ttl
        };
    } else {
        return {
            session: value
        };
    }
}




const SECRET_HEADER = "X-Telegram-Bot-Api-Secret-Token";
const SECRET_HEADER_LOWERCASE = SECRET_HEADER.toLowerCase();
const WRONG_TOKEN_ERROR = "secret token is wrong";
const ok = ()=>new Response(null, {
        status: 200
    });
const okJson = (json)=>new Response(json, {
        status: 200,
        headers: {
            "Content-Type": "application/json"
        }
    });
const unauthorized = ()=>new Response('"unauthorized"', {
        status: 401,
        statusText: WRONG_TOKEN_ERROR
    });
const awsLambda = (event, _context, callback)=>({
        get update () {
            return JSON.parse(event.body ?? "{}");
        },
        header: event.headers[SECRET_HEADER] ?? event.headers[SECRET_HEADER_LOWERCASE],
        end: ()=>callback(null, {
                statusCode: 200
            }),
        respond: (json)=>callback(null, {
                statusCode: 200,
                headers: {
                    "Content-Type": "application/json"
                },
                body: json
            }),
        unauthorized: ()=>callback(null, {
                statusCode: 401
            })
    });
const awsLambdaAsync = (event, _context)=>{
    let resolveResponse;
    return {
        get update () {
            return JSON.parse(event.body ?? "{}");
        },
        header: event.headers[SECRET_HEADER] ?? event.headers[SECRET_HEADER_LOWERCASE],
        end: ()=>resolveResponse({
                statusCode: 200
            }),
        respond: (json)=>resolveResponse({
                statusCode: 200,
                headers: {
                    "Content-Type": "application/json"
                },
                body: json
            }),
        unauthorized: ()=>resolveResponse({
                statusCode: 401
            }),
        handlerReturn: new Promise((res)=>resolveResponse = res)
    };
};
const azure = (context, request)=>({
        get update () {
            return request.body;
        },
        header: request.headers?.[SECRET_HEADER_LOWERCASE],
        end: ()=>context.res = {
                status: 200,
                body: ""
            },
        respond: (json)=>{
            if (typeof context.res?.send === "function") {
                context.res?.set?.("Content-Type", "application/json");
                context.res.send(json);
            } else {
                context.res = {
                    status: 200,
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: json
                };
            }
        },
        unauthorized: ()=>{
            if (typeof context.res?.send === "function") {
                context.res.send(401, WRONG_TOKEN_ERROR);
            } else {
                context.res = {
                    status: 401,
                    body: WRONG_TOKEN_ERROR
                };
            }
        }
    });
const azureV4 = (request)=>{
    let resolveResponse;
    return {
        get update () {
            return request.json();
        },
        header: request.headers.get(SECRET_HEADER) || undefined,
        end: ()=>resolveResponse({
                status: 204
            }),
        respond: (json)=>resolveResponse({
                status: 200,
                headers: {
                    "Content-Type": "application/json"
                },
                body: json
            }),
        unauthorized: ()=>resolveResponse({
                status: 401,
                body: WRONG_TOKEN_ERROR
            }),
        handlerReturn: new Promise((resolve)=>resolveResponse = resolve)
    };
};
const bun = (request)=>{
    let resolveResponse;
    return {
        get update () {
            return request.json();
        },
        header: request.headers.get(SECRET_HEADER) || undefined,
        end: ()=>{
            resolveResponse(ok());
        },
        respond: (json)=>{
            resolveResponse(okJson(json));
        },
        unauthorized: ()=>{
            resolveResponse(unauthorized());
        },
        handlerReturn: new Promise((res)=>resolveResponse = res)
    };
};
const cloudflare = (event)=>{
    let resolveResponse;
    event.respondWith(new Promise((resolve)=>{
        resolveResponse = resolve;
    }));
    return {
        get update () {
            return event.request.json();
        },
        header: event.request.headers.get(SECRET_HEADER) || undefined,
        end: ()=>{
            resolveResponse(ok());
        },
        respond: (json)=>{
            resolveResponse(okJson(json));
        },
        unauthorized: ()=>{
            resolveResponse(unauthorized());
        }
    };
};
const cloudflareModule = (request)=>{
    let resolveResponse;
    return {
        get update () {
            return request.json();
        },
        header: request.headers.get(SECRET_HEADER) || undefined,
        end: ()=>{
            resolveResponse(ok());
        },
        respond: (json)=>{
            resolveResponse(okJson(json));
        },
        unauthorized: ()=>{
            resolveResponse(unauthorized());
        },
        handlerReturn: new Promise((res)=>resolveResponse = res)
    };
};
const express = (req, res)=>({
        get update () {
            return req.body;
        },
        header: req.header(SECRET_HEADER),
        end: ()=>res.end(),
        respond: (json)=>{
            res.set("Content-Type", "application/json");
            res.send(json);
        },
        unauthorized: ()=>{
            res.status(401).send(WRONG_TOKEN_ERROR);
        }
    });
const fastify = (request, reply)=>({
        get update () {
            return request.body;
        },
        header: request.headers[SECRET_HEADER_LOWERCASE],
        end: ()=>reply.send(""),
        respond: (json)=>reply.headers({
                "Content-Type": "application/json"
            }).send(json),
        unauthorized: ()=>reply.code(401).send(WRONG_TOKEN_ERROR)
    });
const hono = (c)=>{
    let resolveResponse;
    return {
        get update () {
            return c.req.json();
        },
        header: c.req.header(SECRET_HEADER),
        end: ()=>{
            resolveResponse(c.body(""));
        },
        respond: (json)=>{
            c.header("Content-Type", "application/json");
            resolveResponse(c.body(json));
        },
        unauthorized: ()=>{
            c.status(401);
            resolveResponse(c.body(""));
        },
        handlerReturn: new Promise((res)=>resolveResponse = res)
    };
};
const http = (req, res)=>{
    const secretHeaderFromRequest = req.headers[SECRET_HEADER_LOWERCASE];
    return {
        get update () {
            return new Promise((resolve, reject)=>{
                const chunks = [];
                req.on("data", (chunk)=>chunks.push(chunk)).once("end", ()=>{
                    const raw = Buffer.concat(chunks).toString("utf-8");
                    try {
                        resolve(JSON.parse(raw));
                    } catch (err) {
                        reject(err);
                    }
                }).once("error", reject);
            });
        },
        header: Array.isArray(secretHeaderFromRequest) ? secretHeaderFromRequest[0] : secretHeaderFromRequest,
        end: ()=>res.end(),
        respond: (json)=>res.writeHead(200, {
                "Content-Type": "application/json"
            }).end(json),
        unauthorized: ()=>res.writeHead(401).end(WRONG_TOKEN_ERROR)
    };
};
const koa = (ctx)=>({
        get update () {
            return ctx.request.body;
        },
        header: ctx.get(SECRET_HEADER) || undefined,
        end: ()=>{
            ctx.body = "";
        },
        respond: (json)=>{
            ctx.set("Content-Type", "application/json");
            ctx.response.body = json;
        },
        unauthorized: ()=>{
            ctx.status = 401;
        }
    });
const nextJs = (request, response)=>({
        get update () {
            return request.body;
        },
        header: request.headers[SECRET_HEADER_LOWERCASE],
        end: ()=>response.end(),
        respond: (json)=>{
            response.status(200);
            response.setHeader?.("Content-Type", "application/json");
            response.send(json);
        },
        unauthorized: ()=>response.status(401).send(WRONG_TOKEN_ERROR)
    });
const nhttp = (rev)=>({
        get update () {
            return rev.body;
        },
        header: rev.headers.get(SECRET_HEADER) || undefined,
        end: ()=>rev.response.sendStatus(200),
        respond: (json)=>{
            rev.response.setHeader?.("content-type", "application/json");
            return rev.response.status(200).send(json);
        },
        unauthorized: ()=>rev.response.status(401).send(WRONG_TOKEN_ERROR)
    });
const oak = (ctx)=>({
        get update () {
            return ctx.request.body.json();
        },
        header: ctx.request.headers.get(SECRET_HEADER) || undefined,
        end: ()=>{
            ctx.response.status = 200;
        },
        respond: (json)=>{
            ctx.response.type = "json";
            ctx.response.body = json;
        },
        unauthorized: ()=>{
            ctx.response.status = 401;
        }
    });
const serveHttp = (requestEvent)=>({
        get update () {
            return requestEvent.request.json();
        },
        header: requestEvent.request.headers.get(SECRET_HEADER) || undefined,
        end: ()=>requestEvent.respondWith(ok()),
        respond: (json)=>requestEvent.respondWith(okJson(json)),
        unauthorized: ()=>requestEvent.respondWith(unauthorized())
    });
const stdHttp = (req)=>{
    let resolveResponse;
    return {
        get update () {
            return req.json();
        },
        header: req.headers.get(SECRET_HEADER) || undefined,
        end: ()=>{
            if (resolveResponse) resolveResponse(ok());
        },
        respond: (json)=>{
            if (resolveResponse) resolveResponse(okJson(json));
        },
        unauthorized: ()=>{
            if (resolveResponse) resolveResponse(unauthorized());
        },
        handlerReturn: new Promise((res)=>resolveResponse = res)
    };
};
const sveltekit = ({ request })=>{
    let resolveResponse;
    return {
        get update () {
            return request.json();
        },
        header: request.headers.get(SECRET_HEADER) || undefined,
        end: ()=>{
            if (resolveResponse) resolveResponse(ok());
        },
        respond: (json)=>{
            if (resolveResponse) resolveResponse(okJson(json));
        },
        unauthorized: ()=>{
            if (resolveResponse) resolveResponse(unauthorized());
        },
        handlerReturn: new Promise((res)=>resolveResponse = res)
    };
};
const worktop = (req, res)=>({
        get update () {
            return req.json();
        },
        header: req.headers.get(SECRET_HEADER) ?? undefined,
        end: ()=>res.end(null),
        respond: (json)=>res.send(200, json, {
                "content-type": "application/json"
            }),
        unauthorized: ()=>res.send(401, WRONG_TOKEN_ERROR)
    });
const elysia = (ctx)=>{
    let resolveResponse;
    return {
        get update () {
            return ctx.body;
        },
        header: ctx.headers[SECRET_HEADER_LOWERCASE],
        end () {
            resolveResponse("");
        },
        respond (json) {
            ctx.set.headers["content-type"] = "application/json";
            resolveResponse(json);
        },
        unauthorized () {
            ctx.set.status = 401;
            resolveResponse("");
        },
        handlerReturn: new Promise((res)=>resolveResponse = res)
    };
};
const adapters = {
    "aws-lambda": awsLambda,
    "aws-lambda-async": awsLambdaAsync,
    azure,
    "azure-v4": azureV4,
    bun,
    cloudflare,
    "cloudflare-mod": cloudflareModule,
    elysia,
    express,
    fastify,
    hono,
    http,
    https: http,
    koa,
    "next-js": nextJs,
    nhttp,
    oak,
    serveHttp,
    "std/http": stdHttp,
    sveltekit,
    worktop
};
const debugErr1 = browser$1("grammy:error");
const callbackAdapter = (update, callback, header, unauthorized = ()=>callback('"unauthorized"'))=>({
        update: Promise.resolve(update),
        respond: callback,
        header,
        unauthorized
    });
const adapters1 = {
    ...adapters,
    callback: callbackAdapter
};
function compareSecretToken(header, token) {
    if (token === undefined) {
        return true;
    }
    if (header === undefined) {
        return false;
    }
    const encoder = new TextEncoder();
    const headerBytes = encoder.encode(header);
    const tokenBytes = encoder.encode(token);
    if (headerBytes.length !== tokenBytes.length) {
        return false;
    }
    let hasDifference = 0;
    for(let i = 0; i < tokenBytes.length; i++){
        const headerByte = headerBytes[i];
        const tokenByte = tokenBytes[i];
        hasDifference |= headerByte ^ tokenByte;
    }
    return hasDifference === 0;
}
function webhookCallback(bot, adapter = defaultAdapter, onTimeout, timeoutMilliseconds, secretToken) {
    if (bot.isRunning()) {
        throw new Error("Bot is already running via long polling, the webhook setup won't receive any updates!");
    } else {
        bot.start = ()=>{
            throw new Error("You already started the bot via webhooks, calling `bot.start()` starts the bot with long polling and this will prevent your webhook setup from receiving any updates!");
        };
    }
    const { onTimeout: timeout = "throw", timeoutMilliseconds: ms = 10_000, secretToken: token } = typeof onTimeout === "object" ? onTimeout : {
        onTimeout,
        timeoutMilliseconds,
        secretToken
    };
    let initialized = false;
    const server = typeof adapter === "string" ? adapters1[adapter] : adapter;
    return async (...args)=>{
        const handler = server(...args);
        if (!initialized) {
            await bot.init();
            initialized = true;
        }
        if (!compareSecretToken(handler.header, token)) {
            await handler.unauthorized();
            return handler.handlerReturn;
        }
        let usedWebhookReply = false;
        const webhookReplyEnvelope = {
            async send (json) {
                usedWebhookReply = true;
                await handler.respond(json);
            }
        };
        await timeoutIfNecessary(bot.handleUpdate(await handler.update, webhookReplyEnvelope), typeof timeout === "function" ? ()=>timeout(...args) : timeout, ms);
        if (!usedWebhookReply) handler.end?.();
        return handler.handlerReturn;
    };
}
function timeoutIfNecessary(task, onTimeout, timeout) {
    if (timeout === Infinity) return task;
    return new Promise((resolve, reject)=>{
        const handle = setTimeout(()=>{
            debugErr1(`Request timed out after ${timeout} ms`);
            if (onTimeout === "throw") {
                reject(new Error(`Request timed out after ${timeout} ms`));
            } else {
                if (typeof onTimeout === "function") onTimeout();
                resolve();
            }
            const now = Date.now();
            task.finally(()=>{
                const diff = Date.now() - now;
                debugErr1(`Request completed ${diff} ms after timeout!`);
            });
        }, timeout);
        task.then(resolve).catch(reject).finally(()=>clearTimeout(handle));
    });
}









return { Bot, Keyboard, InlineKeyboard, InputFile };
})();
const DEFAULTS = {"summary":true,"scanner":false,"gymBooking":false,"weekday":"07:00-22:00","weekend":"07:00-22:00","step":30,"capacity":500,"daysAhead":14,"cancelHours":2,"tables":0,"lockers":0,"rules":""};
MODS["demo-kit"] = (require, module, exports) => {
'use strict';
const T = require('./time');
const { openDb } = require('./db');
const { makeCore, normPhone } = require('./core');
const { makeStaff } = require('./staff');
const { makeImport } = require('./import');
const { makeDeskApi } = require('./desk-api');
const { makeBoss } = require('./boss-chat');
const { makePhone, OWNER, RULES } = require('./phone');

/** Уночі зал зачинений і показувати нічого, тому до 7 ранку демо живе вчорашнім вечором, о 20:20. */
function demoClock(now = () => new Date()) {
  const real = now(), hm = T.stamp(real).slice(11);
  if (hm >= '07:30') return now;
  const eve = Date.parse(T.startUtc(T.addDays(T.day(real), -1))) + (20 * 60 + 20) * 6e4, off = eve - real.getTime();
  return () => new Date(now().getTime() + off);
}
/** Увесь показ в одному місці: вигаданий клуб, сайт і бот на одній базі. Однаковий для програми й для сторінки в браузері. */
function makeDemo({ now, dataDir = '', defaults, web = false, port = 0, photosDir = '' }) {
  const clock = demoClock(now), db = openDb(dataDir, { demo: true, now: clock() });
  const cfg = { demo: true, web, backend: 'own', port, dataDir, botName: '', publicUrl: '', owners: [OWNER], admins: [], defaults: { ...defaults, rules: RULES, rulesUrl: '', privacyUrl: '', phone: '+380000000000', address: 'Ужгород' } };
  let phone = null;
  const send = (id, text, button, opt) => { if (phone) phone.push(id, text, button, opt); };
  const core = makeCore(db, cfg, { clock, send, sendAdmins: (t, rows) => core.staffIds().forEach((id) => send(id, t, rows)) });
  const staff = makeStaff(db, core, { clock, send, photosDir }), importer = makeImport(db, core, normPhone);
  const broadcast = (ids, text, button) => { ids.forEach((id) => send(id, text, button)); return ids.length; };
  const desk = makeDeskApi({ db, core, staff, cfg, importer, broadcast, clock }), boss = makeBoss(core, desk, { broadcast });
  phone = desk.phone = makePhone({ db, core, cfg, importer, office: desk, boss });
  const once = (key) => db.prepare('INSERT OR IGNORE INTO sent(key,at) VALUES(?,?)').run(key, clock().toISOString()).changes === 1;
  /** Раз на хвилину: нагадування, покинуті оплати, вечірній підсумок. */
  const tick = () => { core.tick(); const s = boss.evening(once); if (s) broadcast(s.ids, s.text); };
  return { db, core, staff, cfg, desk, boss, phone, clock, broadcast, tick, importer };
}
module.exports = { makeDemo, demoClock };

};
MODS["time"] = (require, module, exports) => {
'use strict';
const TZ = 'Europe/Kiev';
const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
/** «2026-12-29T19:55» за київським часом */
const stamp = (d) => fmt.format(d).replace(' ', 'T').slice(0, 16);
const day = (d) => stamp(d).slice(0, 10);
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const diffDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && addDays(s, 0) === s;
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toHM = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const ua = (iso) => iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4);
// Київ зсунутий від UTC на цілі години, тому досить порахувати кожну годину один раз
const byHour = new Map();
const local = (iso) => { const k = iso.slice(0, 13); let v = byHour.get(k); if (!v) { if (byHour.size > 20000) byHour.clear(); v = stamp(new Date(k + ':00:00Z')).slice(0, 13); byHour.set(k, v); } return v; };
/** День і година за Києвом для запису з бази, швидко навіть на тисячах рядків. */
const dayOf = (iso) => local(iso).slice(0, 10);
const hourOf = (iso) => Number(local(iso).slice(11, 13));
/** Коли за UTC починається цей київський день. */
const startUtc = (d) => { for (const h of [3, 2]) { const x = new Date(Date.parse(d + 'T00:00:00Z') - h * 36e5); if (stamp(x) === d + 'T00:00') return x.toISOString(); } return new Date(Date.parse(d + 'T00:00:00Z') - 2 * 36e5).toISOString(); };
module.exports = { dayOf, hourOf, startUtc, stamp, day, addDays, diffDays, isDate, toMin, toHM, ua };

};
MODS["db"] = (require, module, exports) => {
'use strict';
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const seed = require('./seed');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS clients(
  id INTEGER PRIMARY KEY, tg_id INTEGER UNIQUE, phone TEXT UNIQUE, name TEXT NOT NULL,
  code TEXT UNIQUE, ext_id TEXT UNIQUE, notify INTEGER NOT NULL DEFAULT 1, accepted TEXT, source TEXT, name_by TEXT DEFAULT 'desk', ext_name TEXT, ext TEXT, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS plans(
  id INTEGER PRIMARY KEY, grp TEXT NOT NULL, name TEXT NOT NULL, sub TEXT, price INTEGER NOT NULL,
  days INTEGER NOT NULL, visits INTEGER, freeze_count INTEGER NOT NULL DEFAULT 0, freeze_days INTEGER NOT NULL DEFAULT 0,
  desk_only INTEGER NOT NULL DEFAULT 0, trial INTEGER NOT NULL DEFAULT 0, people INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS memberships(
  id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id), plan_id INTEGER REFERENCES plans(id),
  name TEXT NOT NULL, starts TEXT NOT NULL, ends TEXT NOT NULL, visits_left INTEGER,
  freezes_left INTEGER NOT NULL DEFAULT 0, freeze_days INTEGER NOT NULL DEFAULT 0, frozen_from TEXT, frozen_to TEXT,
  order_id INTEGER, source TEXT NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY, client_id INTEGER REFERENCES clients(id), kind TEXT NOT NULL, plan_id INTEGER,
  items TEXT, title TEXT NOT NULL, total INTEGER NOT NULL, pay TEXT NOT NULL, status TEXT NOT NULL,
  invoice_id TEXT UNIQUE, table_no INTEGER, paid_at TEXT, paid_by TEXT, paid_how TEXT, refunded_at TEXT, created TEXT NOT NULL, discount INTEGER NOT NULL DEFAULT 0, refunded_by TEXT);
CREATE TABLE IF NOT EXISTS trainers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, about TEXT, hours TEXT NOT NULL, days TEXT NOT NULL DEFAULT '1234567', active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS bookings(
  id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id), kind TEXT NOT NULL, trainer_id INTEGER,
  date TEXT NOT NULL, time TEXT NOT NULL, status TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS visits(id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL, membership_id INTEGER NOT NULL, date TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, cat TEXT NOT NULL, name TEXT NOT NULL, price INTEGER NOT NULL, stock INTEGER NOT NULL, photo TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sync(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, text TEXT NOT NULL, data TEXT, status TEXT NOT NULL DEFAULT 'todo', created TEXT NOT NULL, done_at TEXT, done_by TEXT);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS asks(id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id), kind TEXT NOT NULL, text TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created TEXT NOT NULL, done_at TEXT, done_by TEXT);
CREATE TABLE IF NOT EXISTS roster(ext_id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, name TEXT NOT NULL, code TEXT, plan TEXT, till TEXT, ext TEXT, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS team(id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, pin TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, team_id INTEGER NOT NULL REFERENCES team(id), created TEXT NOT NULL, seen TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS shifts(id INTEGER PRIMARY KEY, opened_at TEXT NOT NULL, opened_by TEXT NOT NULL, cash_start INTEGER NOT NULL, closed_at TEXT, closed_by TEXT, cash_must INTEGER, cash_end INTEGER, note TEXT);
CREATE TABLE IF NOT EXISTS cashbox(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, amount INTEGER NOT NULL, note TEXT NOT NULL, by_who TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS moves(id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL, qty INTEGER NOT NULL, rest INTEGER NOT NULL, kind TEXT NOT NULL, cost INTEGER, note TEXT, by_who TEXT, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS journal(id INTEGER PRIMARY KEY, at TEXT NOT NULL, by_who TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, client_id INTEGER, amount INTEGER);
CREATE TABLE IF NOT EXISTS sent(key TEXT PRIMARY KEY, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS orders_paid ON orders(paid_at);
CREATE INDEX IF NOT EXISTS orders_client ON orders(client_id);
CREATE INDEX IF NOT EXISTS memberships_client ON memberships(client_id);
CREATE INDEX IF NOT EXISTS visits_date ON visits(date);
CREATE UNIQUE INDEX IF NOT EXISTS one_visit ON visits(client_id, date);
CREATE UNIQUE INDEX IF NOT EXISTS one_slot ON bookings(client_id, date, time) WHERE status IN ('booked','request');
CREATE UNIQUE INDEX IF NOT EXISTS one_trainer ON bookings(trainer_id, date, time) WHERE status IN ('booked','request') AND trainer_id IS NOT NULL;
`;

function openDb(dir, { demo = false, trial = false, now = new Date() } = {}) {
  let file = ':memory:';
  if (dir) { fs.mkdirSync(dir, { recursive: true }); file = path.join(dir, 'client.sqlite'); }
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  const cols = (t) => db.pragma(`table_info(${t})`);
  const old = cols('orders');
  if (old.length && !old.some((c) => c.name === 'discount')) { // стара таблиця вимагала клієнта для кожного продажу: перекладаємо рядки в нову
    db.pragma('foreign_keys = OFF');
    db.transaction(() => { const c = old.map((x) => x.name).join(); db.exec('ALTER TABLE orders RENAME TO orders_old'); db.exec(SCHEMA); db.exec(`INSERT INTO orders(${c}) SELECT ${c} FROM orders_old; DROP TABLE orders_old`); })();
    db.pragma('foreign_keys = ON');
  }
  db.exec(SCHEMA);
  const add = (t, c, type) => { if (!cols(t).some((x) => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`); };
  add('clients', 'note', 'TEXT'); add('clients', 'birth', 'TEXT'); add('clients', 'staff', 'TEXT');
  add('products', 'cost', 'INTEGER'); add('products', 'barcode', 'TEXT'); add('products', 'low', 'INTEGER NOT NULL DEFAULT 3');
  add('shifts', 'card_must', 'INTEGER'); add('shifts', 'card_end', 'INTEGER');
  add('visits', 'locker', 'INTEGER'); add('visits', 'out_at', 'TEXT'); add('visits', 'by_who', 'TEXT');
  // кожна зміна залишку лишає слід, хоч би хто її зробив: бот, рецепція чи власник
  db.exec(`CREATE TRIGGER IF NOT EXISTS stock_move AFTER UPDATE OF stock ON products WHEN OLD.stock<>NEW.stock BEGIN
    INSERT INTO moves(product_id,qty,rest,kind,at) VALUES(NEW.id,NEW.stock-OLD.stock,NEW.stock,CASE WHEN NEW.stock<OLD.stock THEN 'sale' ELSE 'back' END,strftime('%Y-%m-%dT%H:%M:%fZ','now')); END`);
  if (!db.pragma('table_info(clients)').some((c) => c.name === 'source')) db.exec('ALTER TABLE clients ADD COLUMN source TEXT'); // бази, створені до цього поля
  if (!db.pragma('table_info(clients)').some((c) => c.name === 'name_by')) db.exec("ALTER TABLE clients ADD COLUMN name_by TEXT DEFAULT 'desk'");
  for (const [t, c] of [['clients', 'ext_name'], ['clients', 'ext'], ['roster', 'ext']]) if (!db.pragma(`table_info(${t})`).some((x) => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} TEXT`);
  if (!db.prepare('SELECT count(*) n FROM plans').get().n) seed.plans(db);
  if ((demo || trial) && !db.prepare('SELECT count(*) n FROM clients').get().n) {
    seed.demo(db, now);
    if (demo) require('./demo').club(db, now);
    if (trial) db.prepare('UPDATE clients SET tg_id=NULL').run(); // вигаданим людям не пишемо
  }
  return db;
}
module.exports = { openDb };

};
MODS["seed"] = (require, module, exports) => {
'use strict';
const { day, addDays } = require('./time');

// Ціни й умови з публічної сторінки клубу, 29.12.2026
const S = 'START', C = 'COMFORT', V = 'Відвідування', F = 'Сімейні';
const PLANS = [
  [V, 'Пробне відвідування', 'Перше тренування безкоштовно', 0, 1, 1, 0, 0, { trial: 1, desk: 1 }],
  [V, 'Разове відвідування', 'Спробуй Level Nine', 400, 1, 1, 0, 0],
  [V, 'WEEK POWER 7', 'Рухайся далі', 1000, 7, null, 0, 0],
  [V, 'СИЛА 8', 'Регулярність у дії', 1650, 30, 8, 0, 0],
  [V, 'СИЛА 12', 'Регулярність у дії', 1950, 30, 12, 0, 0],
  [S, 'START · місяць', 'Твій перший крок', 2150, 30, null, 0, 0],
  [S, 'PROGRESS · 3 місяці', 'Час для результату', 5700, 90, null, 1, 14],
  [S, 'RESULT · 6 місяців', 'Пів року змін', 10400, 180, null, 2, 13],
  [S, 'LEGEND · рік', 'Рік сили та дисципліни', 18000, 360, null, 2, 15],
  [C, 'COMFORT · місяць', 'Level Nine Comfort', 2600, 30, null, 0, 0],
  [C, 'COMFORT · 3 місяці', 'Комфорт у кожному тренуванні', 7000, 90, null, 1, 14],
  [C, 'COMFORT · 6 місяців', 'Шість місяців змін', 13000, 180, null, 2, 10],
  [C, 'COMFORT · рік', 'Рік сили та дисципліни', 23000, 360, null, 2, 15],
  [F, 'FAMILY POWER 2', 'Тренуйтеся разом: двоє', 32500, 360, null, 2, 15, { desk: 1, people: 2 }],
  [F, 'FAMILY POWER 3', 'Тренуйтеся разом: троє', 42000, 360, null, 2, 15, { desk: 1, people: 3 }],
];

function plans(db) {
  const q = db.prepare('INSERT INTO plans(grp,name,sub,price,days,visits,freeze_count,freeze_days,desk_only,trial,people,sort) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
  db.transaction(() => PLANS.forEach((p, i) => q.run(...p.slice(0, 8), p[8]?.desk || 0, p[8]?.trial || 0, p[8]?.people || 1, i)))();
}

// Лише для показу: усі люди, тренери й товари вигадані
function demo(db, now = new Date()) {
  const t = day(now), at = now.toISOString();
  db.transaction(() => {
    const c = db.prepare('INSERT INTO clients(id,tg_id,phone,name,code,accepted,created) VALUES(?,?,?,?,?,?,?)');
    c.run(1, 1001, '+380000000001', 'Олена Приклад', '90000001', at, at);
    c.run(2, 1002, '+380000000002', 'Андрій Зразок', '90000002', at, at);
    c.run(3, 1003, '+380000000003', 'Марко Новенький', '90000003', null, at);
    const m = db.prepare('INSERT INTO memberships(client_id,plan_id,name,starts,ends,visits_left,freezes_left,freeze_days,source,created) VALUES(?,?,?,?,?,?,?,?,?,?)');
    m.run(1, 7, 'PROGRESS · 3 місяці', addDays(t, -40), addDays(t, 49), null, 1, 14, 'demo', at);
    m.run(2, 4, 'СИЛА 8', addDays(t, -26), addDays(t, 3), 2, 0, 0, 'demo', at);
    const tr = db.prepare('INSERT INTO trainers(name,about,hours,days) VALUES(?,?,?,?)');
    tr.run('Тренер Перший', 'Сила, техніка базових вправ', '10:00-14:00', '1234567');
    tr.run('Тренер Другий', 'Набір маси, схуднення', '15:00-20:00', '12345');
    const p = db.prepare('INSERT INTO products(cat,name,price,stock) VALUES(?,?,?,?)');
    [['Напої', 'Вода негазована 0,5 л', 30, 24], ['Напої', 'Ізотонік 0,5 л', 60, 12], ['Напої', 'Енергетик 0,25 л', 55, 0],
      ['Батончики', 'Протеїновий батончик, фісташка', 90, 20], ['Батончики', 'Протеїновий батончик, карамель', 90, 3],
      ['Спортпіт', 'Порція протеїну, шоколад', 120, 15], ['Спортпіт', 'Передтренувальна порція', 100, 9],
      ['Інше', 'Оренда рушника', 80, 40]].forEach((x) => p.run(...x));
    const o = db.prepare("INSERT INTO orders(client_id,kind,plan_id,items,title,total,pay,status,paid_at,paid_by,paid_how,created) VALUES(?,?,?,?,?,?,?,'done',?,'demo',?,?)");
    [[1, 7, 40, 'online'], [2, 4, 26, 'cash'], [2, 6, 9, 'card'], [1, 5, 4, 'cash'], [2, 2, 0, 'card']].forEach(([cid, pid, ago, how]) => {
      const pl = PLANS[pid - 1], when = new Date(now.getTime() - ago * 864e5).toISOString();
      o.run(cid, 'plan', pid, null, pl[1], pl[3], how === 'online' ? 'online' : 'desk', when, how, when);
    });
    o.run(1, 'bar', null, '[]', 'Ізотонік 0,5 л ×2', 120, 'online', at, 'online', at);
    db.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('tables', '4');
  })();
}
module.exports = { plans, demo, PLANS };

};
MODS["demo"] = (require, module, exports) => {
'use strict';
const T = require('./time');
const { makeTeam } = require('./team');

const MEN = 'Андрій Богдан Василь Віталій Володимир Дмитро Денис Євген Іван Ігор Кирило Костянтин Мар’ян Микола Назар Олег Олександр Павло Петро Роман Сергій Станіслав Тарас Юрій Ярослав'.split(' ');
const WOMEN = 'Аліна Анастасія Анна Вікторія Дарина Діана Ірина Катерина Лілія Марія Марта Наталія Оксана Олеся Ольга Софія Тетяна Уляна Христина Юлія'.split(' ');
const LAST = 'Бондар Варга Вовк Гайдук Гнат Данко Довган Жук Кедик Керекеш Коваль Козак Коротич Кравець Кузьма Лазар Лемак Лис Мельник Мороз Олійник Павлюк Петрик Попик Роман Росоха Рубіш Савка Сабов Сакаль Сидор Сойма Стецько Ткач Турок Фенич Хома Цап Чорней Шевчук Шуфрич Щур Яцко'.split(' ');
const GOODS = [
  ['Напої', 'Вода негазована 0,5 л', 30, 14, 64, 12], ['Напої', 'Вода газована 0,5 л', 30, 14, 38, 12], ['Напої', 'Ізотонік 0,5 л', 60, 34, 21, 8], ['Напої', 'Енергетик 0,25 л', 55, 33, 4, 6], ['Напої', 'Кава американо', 45, 12, 180, 20], ['Напої', 'Капучино', 60, 21, 140, 20],
  ['Батончики', 'Батончик протеїновий, фісташка', 90, 56, 26, 6], ['Батончики', 'Батончик протеїновий, карамель', 90, 56, 2, 6], ['Батончики', 'Батончик злаковий', 45, 22, 31, 6], ['Батончики', 'Печиво протеїнове', 85, 50, 14, 5],
  ['Спортпіт', 'Протеїн, порція, шоколад', 120, 62, 42, 10], ['Спортпіт', 'Протеїн, порція, ваніль', 120, 62, 35, 10], ['Спортпіт', 'Передтрен, порція', 100, 48, 9, 10], ['Спортпіт', 'Креатин, порція', 50, 14, 60, 10],
  ['Інше', 'Рушник, оренда', 80, 15, 40, 5], ['Інше', 'Замок для шафки', 150, 85, 7, 3], ['Інше', 'Лямки', 350, 210, 5, 2],
];

/** Вигаданий клуб за чотири місяці: люди, продажі, приходи, зміни. Лише для показу. */
function club(db, now = new Date()) {
  let seed = 5;
  const r = () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }, pick = (a) => a[Math.floor(r() * a.length)];
  const q = (s) => db.prepare(s), t = T.day(now), nowIso = now.toISOString(), DAYS = 125;
  const at = (d, h, m = Math.floor(r() * 60)) => new Date(Date.parse(T.startUtc(d)) + (h * 60 + m) * 6e4).toISOString();
  const team = makeTeam(db);
  db.transaction(() => {
    const A = `t${team.save({ name: 'Аліна', role: 'desk', pin: '1111' })}`, B = `t${team.save({ name: 'Данило', role: 'desk', pin: '2222' })}`;
    team.save({ name: 'Власник', role: 'owner', pin: '999999' });
    const onDuty = (d) => (T.diffDays('2026-01-01', d) % 4 < 2 ? A : B); // два через два

    q('DELETE FROM products').run(); q("DELETE FROM orders WHERE paid_by='demo'").run();
    const ins = q('INSERT INTO products(cat,name,price,cost,stock,low,barcode) VALUES(?,?,?,?,?,?,?)');
    GOODS.forEach(([cat, n, price, cost, stock, low], i) => ins.run(cat, n, price, cost, stock, low, cat === 'Інше' || n.startsWith('Ка') ? null : String(4820000000010 + i * 7)));
    const goods = q('SELECT * FROM products').all(), plans = Object.fromEntries(q('SELECT * FROM plans').all().map((p) => [p.name, p]));
    const MIX = [['START · місяць', 34], ['СИЛА 8', 18], ['СИЛА 12', 17], ['PROGRESS · 3 місяці', 13], ['COMFORT · місяць', 10], ['RESULT · 6 місяців', 5], ['LEGEND · рік', 3]].flatMap(([n, w]) => Array(w).fill(n));
    const HOURS = [[8, 6], [9, 8], [10, 6], [11, 4], [12, 3], [13, 2], [14, 2], [15, 4], [16, 7], [17, 12], [18, 17], [19, 15], [20, 7]].flatMap(([h, w]) => Array(w).fill(h));

    const client = q('INSERT INTO clients(tg_id,phone,name,code,accepted,source,birth,created) VALUES(?,?,?,?,?,?,?,?)');
    const order = q("INSERT INTO orders(client_id,kind,plan_id,items,title,total,discount,pay,status,paid_at,paid_by,paid_how,created) VALUES(?,?,?,?,?,?,?,?,'done',?,?,?,?)");
    const member = q('INSERT INTO memberships(client_id,plan_id,name,starts,ends,visits_left,freezes_left,freeze_days,order_id,source,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)');
    const visit = q('INSERT OR IGNORE INTO visits(client_id,membership_id,date,at,by_who) VALUES(?,?,?,?,?)');
    const how = () => { const x = r(); return x < 0.34 ? 'cash' : x < 0.86 ? 'card' : 'online'; };
    const used = new Set([...q('SELECT phone FROM clients').all().map((x) => x.phone), ...require('./phone').GUESTS.map((g) => g.phone), '+380000009001']); // номери гостей показу вільні
    q("UPDATE trainers SET name='Олег Приклад', about='Сила, техніка базових вправ' WHERE id=1").run(); q("UPDATE trainers SET name='Ірина Приклад', about='Схуднення, перші кроки в залі' WHERE id=2").run();
    const sales = []; // продажі треба записати за часом, щоб номери йшли по порядку

    for (let i = 0; i < 236; i += 1) {
      const woman = r() < 0.42, name = `${pick(woman ? WOMEN : MEN)} ${pick(LAST)}`;
      let phone; do phone = `+38000000${String(Math.floor(r() * 1e4)).padStart(4, '0')}`; while (used.has(phone)); used.add(phone);
      const joined = i < 84 ? T.addDays(t, -DAYS - Math.floor(r() * 25)) : T.addDays(t, -Math.floor(Math.pow(r(), 1.25) * DAYS)), inBot = r() < 0.58;
      const birth = `${1978 + Math.floor(r() * 30)}-${String(1 + Math.floor(r() * 12)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`;
      const cid = Number(client.run(inBot ? 2000 + i : null, phone, name, String(91000000 + i * 137), inBot ? nowIso : null, pick(['ig', 'ig', 'friend', 'friend', 'google', 'street']), i === 20 || i === 71 ? `1996${t.slice(4)}` : birth, joined >= t ? nowIso : at(joined, 12)).lastInsertRowid);
      const hour = pick(HOURS), often = 0.3 + r() * 0.36, loyal = 0.6 + r() * 0.38;
      let from = joined, plan = plans[pick(MIX)];
      while (from <= t) {
        const ends = T.addDays(from, plan.days - 1), pay = how(), stamp = at(from, Math.min(20, Math.max(8, hour)));
        if (stamp > nowIso) break;
        const off = plan.days <= 31 && r() < 0.06 ? Math.round(plan.price / 10 / 50) * 50 : 0;
        const m = { cid, plan, starts: from, ends, left: plan.visits, visits: [] };
        sales.push({ stamp, cid, plan, pay, off, m, by: pay === 'online' ? 'mono' : onDuty(from) });
        let last = null, d = from;
        for (; d <= ends && d <= t && m.left !== 0; d = T.addDays(d, 1)) {
          const wd = new Date(d + 'T00:00:00Z').getUTCDay(), p = often * (wd === 0 ? 0.45 : wd === 6 ? 0.7 : 1.12);
          if (last && T.diffDays(last, d) < 2 && r() < 0.75) continue;
          if (r() > p) continue;
          const v = at(d, wd % 6 ? Math.max(7, Math.min(21, hour + Math.floor(r() * 3) - 1)) : 10 + Math.floor(r() * 7));
          if (v > nowIso) continue;
          m.visits.push([d, v]); last = d; if (m.left != null) m.left -= 1;
        }
        const over = m.left === 0 ? last : ends;
        if (over >= t || r() > loyal) break;
        from = T.addDays(over, 1 + Math.floor(r() * 5));
        if (r() < 0.25) plan = plans[pick(MIX)];
      }
    }
    // бар: хтось купує після тренування, хтось заходить без картки
    for (const s of [...sales]) for (const [d, v] of s.m.visits) if (r() < 0.27) {
      const g = pick(goods.filter((x) => x.price < 200)), n = r() < 0.12 ? 2 : 1, cid = r() < 0.55 ? s.cid : null;
      const stamp = new Date(Math.min(Date.parse(v) + 5e6, now.getTime() - 6e4)).toISOString();
      sales.push({ stamp, cid, bar: [{ id: g.id, name: g.name, price: g.price, qty: n, cost: g.cost }], pay: r() < 0.45 ? 'cash' : 'card', by: onDuty(d) });
    }
    sales.sort((a, b) => a.stamp.localeCompare(b.stamp));
    for (const s of sales) {
      if (s.bar) { const [l] = s.bar; order.run(s.cid, 'bar', null, JSON.stringify(s.bar), `${l.name} ×${l.qty}`, l.price * l.qty, 0, 'desk', s.stamp, s.by, s.pay, s.stamp); continue; }
      const id = order.run(s.cid, 'plan', s.plan.id, null, s.plan.name, s.plan.price - s.off, s.off, s.pay === 'online' ? 'online' : 'desk', s.stamp, s.by, s.pay, s.stamp).lastInsertRowid;
      const mid = member.run(s.cid, s.plan.id, s.plan.name, s.m.starts, s.m.ends, s.m.left, s.plan.freeze_count, s.plan.freeze_days, id, s.pay === 'online' ? 'online' : 'desk', s.stamp).lastInsertRowid;
      s.m.visits.forEach(([d, v]) => visit.run(s.cid, mid, d, v, onDuty(d)));
    }
    // шафки: хто прийшов останні півтори години, ще в залі
    const nowIn = q('SELECT id, at FROM visits WHERE date=? ORDER BY at').all(t);
    nowIn.forEach((v, i) => q('UPDATE visits SET locker=?, out_at=? WHERE id=?').run(1 + ((i * 7) % 40), now - Date.parse(v.at) > 54e5 ? new Date(Date.parse(v.at) + 54e5).toISOString() : null, v.id));

    // зміни за два тижні й сьогоднішня відкрита
    const cashOf = (a, b) => q("SELECT coalesce(sum(total),0) n FROM orders WHERE paid_how='cash' AND paid_at>=? AND paid_at<?").get(a, b).n;
    let box = 1000;
    for (let i = 14; i >= 0; i -= 1) {
      const d = T.addDays(t, -i), open = at(d, 6, 52), who = onDuty(d);
      if (open > nowIso) break;
      if (i === 0) { q('INSERT INTO shifts(opened_at,opened_by,cash_start) VALUES(?,?,?)').run(open, who, box); break; }
      const close = at(d, 22, 6), got = cashOf(open, close), out = Math.max(0, Math.floor((box + got - 1000) / 100) * 100), miss = i === 5 ? -50 : 0, term = q("SELECT coalesce(sum(total),0) n FROM orders WHERE paid_how='card' AND paid_at>=? AND paid_at<?").get(at(T.addDays(d, -1), 22, 6), close).n;
      if (out) q("INSERT INTO cashbox(kind,amount,note,by_who,at) VALUES('out',?,?,?,?)").run(out, 'Забрав власник', who, at(d, 22, 1));
      const must = box + got - out;
      q('INSERT INTO shifts(opened_at,opened_by,cash_start,closed_at,closed_by,cash_must,cash_end,card_must,card_end,note) VALUES(?,?,?,?,?,?,?,?,?,?)').run(open, who, box, close, who, must, must + miss, term, term, miss ? 'Помилилися з рештою' : null);
      box = must + miss;
    }
    goods.forEach((g) => q("INSERT INTO moves(product_id,qty,rest,kind,cost,note,by_who,at) VALUES(?,?,?,'in',?,?,?,?)").run(g.id, g.stock + 20, g.stock + 20, g.cost, 'Поставка', A, at(T.addDays(t, -6), 11)));

    // те, що чекає на рецепцію: заявка з бота, бар до столика, прохання виправити ім'я
    const some = q("SELECT c.id, c.name FROM clients c WHERE c.tg_id>2000 AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.client_id=c.id AND m.ends>=?) ORDER BY id").all(t);
    const wait = (cid, p) => q("INSERT INTO orders(client_id,kind,plan_id,title,total,pay,status,created) VALUES(?,'plan',?,?,?,'desk','desk',?)").run(cid, p.id, p.name, p.price, nowIso);
    if (some[0]) wait(some[0].id, plans['START · місяць']);
    if (some[1]) q("INSERT INTO asks(client_id,kind,text,created) VALUES(?,'name',?,?)").run(some[1].id, some[1].name.replace(/^\S+/, 'Олександра'), nowIso);
    const note = q("SELECT v.client_id id FROM visits v WHERE v.date=? ORDER BY v.at DESC").get(t);
    if (note) q('UPDATE clients SET note=? WHERE id=?').run('Болить ліве коліно, без присідань зі штангою', note.id);
    q('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)').run('lockers', '40');

    // журнал дій за останні дні: ті самі продажі й приходи
    const day = at(T.addDays(t, -2), 0), HOW = { cash: 'готівка', card: 'термінал' };
    [...q("SELECT paid_at at, client_id cid, title, total, paid_how how, coalesce(paid_by, '') who FROM orders WHERE paid_at>=? AND paid_how IN ('cash','card')").all(day).map((o) => ({ ...o, kind: 'sale', text: `${o.title}, ${HOW[o.how]}`, sum: o.total })),
      ...q('SELECT v.at, v.client_id cid, m.name title, v.by_who who FROM visits v JOIN memberships m ON m.id=v.membership_id WHERE v.at>=?').all(day).map((v) => ({ ...v, kind: 'visit', text: `Прихід: ${v.title}`, sum: null }))]
      .filter((x) => x.who).sort((a, b) => a.at.localeCompare(b.at)).forEach((x) => q('INSERT INTO journal(at,by_who,kind,text,client_id,amount) VALUES(?,?,?,?,?,?)').run(x.at, x.who, x.kind, x.text, x.cid, x.sum));
  })();
}
module.exports = { club };

};
MODS["team"] = (require, module, exports) => {
'use strict';
const crypto = require('crypto');
const { UserError } = require('./errors');
const { str } = require('./settings');

const fail = (m) => { throw new UserError(m); };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const IDLE = 16 * 36e5; // за стільки годин без діла вхід закінчується
const ROLES = ['desk', 'owner'];

/** Працівники, вхід за PIN і журнал дій. */
function makeTeam(db, { clock = () => new Date() } = {}) {
  const q = (s) => db.prepare(s);
  const iso = () => clock().toISOString();
  const salted = (pin, salt = crypto.randomBytes(16).toString('hex')) => `${salt}:${crypto.scryptSync(pin, salt, 32).toString('hex')}`;
  const same = (pin, stored) => { const [salt, h] = stored.split(':'); return crypto.timingSafeEqual(Buffer.from(h, 'hex'), crypto.scryptSync(pin, salt, 32)); };
  const wrong = new Map(); // хто скільки разів помилився поспіль

  const list = () => q('SELECT id,name,role,active FROM team ORDER BY active DESC, id').all();
  const faces = () => q('SELECT id,name,role FROM team WHERE active=1 ORDER BY id').all();
  const empty = () => !q('SELECT 1 FROM team').get();

  const save = db.transaction((b) => {
    const old = b.id ? q('SELECT * FROM team WHERE id=?').get(b.id) || fail('Працівника не знайдено') : null;
    const name = str(b.name, 40, 'Ім’я'), role = ROLES.includes(b.role) ? b.role : fail('Обери роль'), pin = String(b.pin || ''), active = b.active === false ? 0 : 1;
    if (!old || pin) {
      if (!/^\d{4,8}$/.test(pin)) fail('PIN: від 4 до 8 цифр');
      if (role === 'owner' && pin.length < 6) fail('PIN власника: щонайменше 6 цифр');
    }
    if (old && old.role !== 'owner' && role === 'owner' && !pin) fail('Для власника задай новий PIN, щонайменше 6 цифр');
    if (old && old.role === 'owner' && (role !== 'owner' || !active) && q("SELECT count(*) n FROM team WHERE role='owner' AND active=1").get().n < 2) fail('Має лишитися хоча б один власник');
    if (!old) return Number(q('INSERT INTO team(name,role,pin,active,created) VALUES(?,?,?,?,?)').run(name, role, salted(pin), active, iso()).lastInsertRowid);
    q('UPDATE team SET name=?, role=?, active=?, pin=? WHERE id=?').run(name, role, active, pin ? salted(pin) : old.pin, old.id);
    if (pin || !active) q('DELETE FROM sessions WHERE team_id=?').run(old.id);
    return old.id;
  });

  function login(id, pin) {
    const w = wrong.get(id) || { n: 0, till: 0 }, now = clock().getTime();
    if (w.till > now) fail(`Забагато спроб. Спробуй через ${Math.ceil((w.till - now) / 6e4)} хв`);
    const m = q('SELECT * FROM team WHERE id=? AND active=1').get(id);
    if (!m || !/^\d{4,8}$/.test(String(pin || '')) || !same(String(pin), m.pin)) {
      w.n += 1;
      if (w.n % 5 === 0) w.till = now + Math.min(60, 5 * 3 ** (w.n / 5 - 1)) * 6e4; // 5, 15, 45, далі 60 хвилин
      if (m) wrong.set(id, w);
      fail('Неправильний PIN');
    }
    wrong.delete(id);
    return open(m.id);
  }
  function open(id) {
    const token = crypto.randomBytes(32).toString('hex');
    q('DELETE FROM sessions WHERE seen<?').run(new Date(clock().getTime() - IDLE).toISOString());
    q('INSERT INTO sessions(token,team_id,created,seen) VALUES(?,?,?,?)').run(sha(token), id, iso(), iso());
    return token;
  }
  function who(token) {
    if (!/^[0-9a-f]{64}$/.test(token || '')) return null;
    const s = q('SELECT s.token key, s.seen, t.id, t.name, t.role FROM sessions s JOIN team t ON t.id=s.team_id WHERE s.token=? AND t.active=1').get(sha(token)), now = clock().getTime();
    if (!s || now - Date.parse(s.seen) > IDLE) return null;
    if (now - Date.parse(s.seen) > 6e5) q('UPDATE sessions SET seen=? WHERE token=?').run(iso(), s.key);
    return { id: s.id, name: s.name, role: s.role, by: `t${s.id}` };
  }
  const logout = (token) => { q('DELETE FROM sessions WHERE token=?').run(sha(String(token || ''))); return true; };

  /** «t3» → ім'я працівника; число → хтось із телефона в Telegram. */
  function nameOf(by) {
    const s = String(by || '');
    if (/^t\d+$/.test(s)) { const m = q('SELECT name FROM team WHERE id=?').get(Number(s.slice(1))); return m ? m.name : 'Колишній працівник'; }
    return s === 'mono' ? 'Онлайн' : /^\d+$/.test(s) ? (q('SELECT name FROM clients WHERE tg_id=?').get(Number(s)) || { name: 'Telegram' }).name : '';
  }
  const note = (by, kind, text, { cid = null, amount = null } = {}) => { q('INSERT INTO journal(at,by_who,kind,text,client_id,amount) VALUES(?,?,?,?,?,?)').run(iso(), String(by), kind, text, cid, amount); };
  const journal = ({ cid = null, before = null, limit = 60 } = {}) => q(`SELECT * FROM journal WHERE (@cid IS NULL OR client_id=@cid) AND (@before IS NULL OR id<@before) ORDER BY id DESC LIMIT ${Number(limit)}`)
    .all({ cid, before }).map(({ by_who, ...r }) => ({ ...r, who: nameOf(by_who) }));

  return { list, faces, empty, save, login, open, who, logout, nameOf, note, journal };
}
module.exports = { makeTeam };

};
MODS["errors"] = (require, module, exports) => {
'use strict';
/** Помилка, текст якої можна показати людині. */
class UserError extends Error {}
module.exports = { UserError };

};
MODS["settings"] = (require, module, exports) => {
'use strict';
const { UserError } = require('./errors');
const T = require('./time');

const fail = (m) => { throw new UserError(m); };
const int = (v, min, max, label) => { const n = Number(v); return v !== '' && v != null && Number.isInteger(n) && n >= min && n <= max ? n : fail(`${label}: потрібне число від ${min} до ${max}`); };
const str = (v, max, label, required = true) => { const s = String(v ?? '').trim(); if (required && !s) fail(`${label}: заповни поле`); return s.length <= max ? s : fail(`${label}: не довше ${max} символів`); };
const hours = (v, label) => {
  const m = String(v || '').match(/^(\d{2}:\d{2})-(\d{2}:\d{2})$/);
  return m && m.slice(1).every((t) => t <= '24:00' && t.slice(3) < '60') && T.toMin(m[1]) < T.toMin(m[2]) ? v : fail(`${label}: вкажи години, наприклад 07:00-22:00`);
};
const link = (v, label) => { const s = str(v, 300, label, false); return !s || /^https:\/\/\S+$/.test(s) ? s : fail(`${label}: посилання має починатися з https://`); };

const RULES = {
  weekday: (v) => hours(v, 'Будні'), weekend: (v) => hours(v, 'Вихідні'),
  gymBooking: (v) => !!v, summary: (v) => !!v, scanner: (v) => !!v,
  step: (v) => ([15, 30, 60].includes(Number(v)) ? Number(v) : fail('Крок запису: 15, 30 або 60 хвилин')),
  capacity: (v) => int(v, 1, 1000, 'Місць на один час'), daysAhead: (v) => int(v, 1, 60, 'На скільки днів наперед'),
  cancelHours: (v) => int(v, 0, 48, 'За скільки годин можна скасувати'), tables: (v) => int(v, 0, 60, 'Столиків у барі'), lockers: (v) => int(v, 0, 500, 'Скільки шафок'),
  phone: (v) => str(v, 30, 'Телефон'), address: (v) => str(v, 200, 'Адреса'), rules: (v) => str(v, 20000, 'Правила', false),
  rulesUrl: (v) => link(v, 'Сторінка правил'), privacyUrl: (v) => link(v, 'Політика конфіденційності'),
};
/** Налаштування, які власник міняє сам. У базі лежить лише змінене, решта зі стандартних. */
function makeSettings(db, defaults) {
  let now = null;
  const get = () => now || (now = { ...defaults, ...Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map((r) => [r.key, JSON.parse(r.value)])) });
  const set = db.transaction((patch) => {
    for (const [k, v] of Object.entries(patch)) if (RULES[k]) db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, JSON.stringify(RULES[k](v)));
  });
  return { get, set: (p) => { set(p); now = null; return get(); } };
}
module.exports = { makeSettings, int, str, hours };

};
MODS["phone"] = (require, module, exports) => {
'use strict';
const { makeBot, markup } = require('./bot');
const { UserError } = require('./errors');
const T = require('./time');

/**
 * Телефон для показу: справжній код бота, але замість Telegram повідомлення лишаються тут, а сайт малює їх поруч.
 * Живе лише в демо, з вигаданими людьми. Справжній бот цього файлу не вмикає.
 */
const OWNER = 9001, OWNER_PHONE = '+380000009001';
// останні 4 цифри номера легко набрати на рецепції
const GUESTS = ['1234', '4321', '7777', '5555', '2468', '1357', '3690', '8642'].map((n, i) => ({ id: 7001 + i, phone: `+38000000${n}`, last: n }));
const RULES = 'Це приклад для показу, справжній текст правил додасть клуб.\n\n1. У зал заходимо в змінному взутті.\n2. Після вправи повертаємо гантелі й диски на місце.\n3. Береш рушник на тренажер.\n4. Абонемент діє лише для тебе, передавати його не можна.\n5. Якщо щось болить або незрозуміло, як робити вправу, спитай на рецепції.';

function makePhone({ db, core, cfg, importer = null, office = null, boss = null }) {
  const q = (s) => db.prepare(s);
  const chats = new Map(); // tg → { msgs, keys, seen }
  let rev = 0, update = 0, turn = 0, line = Promise.resolve();
  const chatOf = (id) => { if (!chats.has(id)) chats.set(id, { msgs: [], keys: null, seen: 0 }); return chats.get(id); };
  const mine = (id) => id === OWNER || GUESTS.some((g) => g.id === id);
  const hm = () => T.stamp(core.now()).slice(11);
  const guest = () => GUESTS[turn % GUESTS.length];
  const idOf = (who) => (who === 'owner' ? OWNER : guest().id);

  const bot = makeBot({ ...cfg, botToken: '1:demo', publicUrl: '' }, core, async (o) => (o.pay === 'online' ? `/demo-pay?order=${o.id}` : null), { importer, office, boss, online: () => true });
  bot.botInfo = { id: 1, is_bot: true, first_name: 'LEVEL NINE', username: 'levelnine_demo' };

  let popup = null; // віконце, яке Telegram показує після натискання
  const plain = (x) => JSON.parse(JSON.stringify(x ?? null));
  bot.api.config.use(async (prev, method, p) => {
    const ok = (result) => ({ ok: true, result });
    if (method === 'answerCallbackQuery') { if (p.text) popup = p.text; return ok(true); }
    if (!mine(p.chat_id)) return ok({ message_id: 0, date: 0, chat: { id: p.chat_id, type: 'private' } }); // решта людей вигадані, їм ніхто не пише
    const c = chatOf(p.chat_id), kb = plain(p.reply_markup);
    if (method === 'sendMessage' || method === 'sendPhoto') {
      const m = { id: (rev += 1), me: false, at: hm(), text: p.text || p.caption || '', html: p.parse_mode === 'HTML' };
      if (method === 'sendPhoto') { const code = /Покажи код/.test(p.caption || '') && core.byTg(p.chat_id); if (code) m.code = code.code; else m.photo = true; }
      if (kb && kb.inline_keyboard) m.kb = kb.inline_keyboard.filter((r) => r.length);
      if (kb && kb.keyboard) c.keys = kb.keyboard.map((r) => r.map((b) => (typeof b === 'string' ? { text: b } : { text: b.text, contact: !!b.request_contact }))).filter((r) => r.length);
      if (kb && kb.remove_keyboard) c.keys = null;
      if (kb && kb.force_reply) m.ask = kb.input_field_placeholder || 'Напиши відповідь';
      if (p.disable_notification) m.quiet = true;
      c.msgs.push(m); if (c.msgs.length > 120) c.msgs.splice(0, c.msgs.length - 120);
      return ok({ message_id: m.id, date: Math.floor(core.now() / 1000), chat: { id: p.chat_id, type: 'private' }, from: bot.botInfo, text: m.text, ...(m.photo ? { photo: [{ file_id: 'welcome' }] } : {}) });
    }
    const old = c.msgs.find((m) => m.id === p.message_id);
    if (old && method === 'editMessageText') { rev += 1; old.text = p.text; old.html = p.parse_mode === 'HTML'; old.kb = kb && kb.inline_keyboard ? kb.inline_keyboard.filter((r) => r.length) : null; return ok({ message_id: old.id, date: 0, chat: { id: p.chat_id, type: 'private' } }); }
    if (old && method === 'editMessageReplyMarkup') { rev += 1; old.kb = kb && kb.inline_keyboard ? kb.inline_keyboard : null; return ok(true); }
    return ok(true);
  });

  /** Повідомлення від самої програми: оплату прийнято, прихід відмічено, нова заявка для власника. */
  function push(id, text, button, { silent = false } = {}) {
    if (!mine(id)) return;
    bot.api.sendMessage(id, text, { ...markup(button), ...(silent ? { disable_notification: true } : {}) }).catch((e) => console.error('phone:', e.message));
  }

  const NAMES = { [OWNER]: 'Власник' };
  const from = (id) => ({ id, is_bot: false, first_name: NAMES[id] || 'Гість' });
  const chat = (id) => ({ id, type: 'private', first_name: NAMES[id] || 'Гість' });
  /** Дії йдуть по черзі, як справжні повідомлення в Telegram. */
  const act = (u) => { const run = line.then(async () => { popup = null; await bot.handleUpdate({ update_id: (update += 1), ...u }); return popup; }); line = run.catch(() => {}); return run; };
  const own = (id, text, extra = {}) => { const c = chatOf(id), m = { id: (rev += 1), me: true, at: hm(), text, ...extra }; c.msgs.push(m); return m; };
  const wire = (id, m, more) => ({ message: { message_id: m.id, date: Math.floor(core.now() / 1000), chat: chat(id), from: from(id), ...more } });

  function ownerIn() { // власника клуб уже знає: він заходить одразу в меню
    if (core.byTg(OWNER)) return;
    q("INSERT INTO clients(tg_id,phone,name,code,accepted,source,name_by,notify,created) VALUES(?,?,?,?,?,'other','desk',0,?)").run(OWNER, OWNER_PHONE, 'Власник клубу', '99999901', new Date(core.now()).toISOString(), new Date(core.now() - 200 * 864e5).toISOString());
  }
  ownerIn();

  /** Де зараз показ: кроки ставлять галочки самі, за справжніми записами в базі. */
  function steps() {
    const c = core.byTg(guest().id), n = (s, ...a) => (c ? q(s).get(...a).n : 0);
    return {
      last: guest().last, cid: c ? c.id : 0, name: c && c.name_by ? c.name : '',
      in: !!(c && c.name_by && c.accepted), order: n("SELECT count(*) n FROM orders WHERE client_id=? AND kind='plan' AND status IN ('desk','done')", c && c.id) > 0,
      member: !!(c && core.current(c.id)), visit: n('SELECT count(*) n FROM visits WHERE client_id=?', c && c.id) > 0,
      bar: n("SELECT count(*) n FROM orders WHERE client_id=? AND kind='bar' AND status NOT IN ('cancelled','await')", c && c.id) > 0,
      boss: chatOf(OWNER).msgs.some((m) => m.me && /Цифри/.test(m.text)),
    };
  }
  const unread = (id) => { const c = chatOf(id); return c.msgs.filter((m) => !m.me && m.id > c.seen).length; };
  const view = (who, alert, peek = false) => { // peek: чат не на екрані, тож нове лишається непрочитаним
    const id = idOf(who), c = chatOf(id); if (!peek) c.seen = c.msgs.length ? c.msgs[c.msgs.length - 1].id : 0;
    return { rev: `${turn}.${rev}`, who, alert: alert || null, msgs: c.msgs, keys: c.keys, unread: { client: unread(guest().id), owner: unread(OWNER) }, steps: steps() };
  };

  const WHO = (b) => (b.who === 'owner' ? 'owner' : 'client');
  const does = {
    state: (b) => (b.rev && b.rev === `${turn}.${rev}` ? { same: true, steps: steps() } : view(WHO(b), null, !!b.peek)),
    async start(b) { const id = idOf(WHO(b)), m = own(id, '/start'); return view(WHO(b), await act(wire(id, m, { text: '/start', entities: [{ type: 'bot_command', offset: 0, length: 6 }] }))); },
    async contact(b) {
      const id = idOf(WHO(b)), phone = id === OWNER ? OWNER_PHONE : guest().phone, m = own(id, '', { contact: phone });
      return view(WHO(b), await act(wire(id, m, { contact: { phone_number: phone, first_name: NAMES[id] || 'Гість', user_id: id } })));
    },
    async say(b) {
      const id = idOf(WHO(b)), text = String(b.text || '').trim().slice(0, 2000); if (!text) throw new UserError('Напиши повідомлення');
      const re = b.reply && chatOf(id).msgs.find((x) => x.id === Number(b.reply) && !x.me), m = own(id, text, re ? { re: re.text } : {});
      return view(WHO(b), await act(wire(id, m, { text, ...(re ? { reply_to_message: { message_id: re.id, date: 1, chat: chat(id), from: bot.botInfo, text: re.text } } : {}), ...(/^\/\w+$/.test(text) ? { entities: [{ type: 'bot_command', offset: 0, length: text.length }] } : {}) })));
    },
    async tap(b) {
      const id = idOf(WHO(b)), m = chatOf(id).msgs.find((x) => x.id === Number(b.id));
      if (!m || !(m.kb || []).flat().some((k) => k.callback_data === b.data)) return view(WHO(b)); // кнопка вже змінилась
      return view(WHO(b), await act({ callback_query: { id: String(rev), from: from(id), chat_instance: '1', data: b.data, message: { message_id: m.id, date: 1, chat: chat(id), from: bot.botInfo, text: m.text || '.' } } }));
    },
    /** Тестова оплата замість банку: діє лише для замовлень гостя цього телефону. */
    async pay(b) {
      const o = core.order(Number(b.order)), c = core.byTg(idOf(WHO(b)));
      if (!c || o.client_id !== c.id) throw new UserError('Замовлення не знайдено');
      if (o.status === 'cancelled') throw new UserError('Замовлення вже скасоване');
      const again = core.markPaid(o.id, 'mono').again, id = c.tg_id;
      if (!again) { const m = [...chatOf(id).msgs].reverse().find((x) => (x.kb || []).flat().some((k) => (k.url || '').endsWith(`order=${o.id}`))); if (m) { rev += 1; m.kb = null; m.text = `Замовлення №${o.id}\n\n<b>${o.title.replace(/[&<>]/g, '')}</b>\nОплачено`; } }
      await line; return view(WHO(b));
    },
    order: (b) => { const o = core.order(Number(b.order)); return { id: o.id, title: o.title, total: o.total, paid: !!o.paid_at, gone: o.status === 'cancelled' }; },
    /** Ще раз спочатку: новий гість із новим номером. */
    async again() {
      const was = core.byTg(guest().id); // попередній гість пішов: його неоплачені заявки на рецепції вже не потрібні
      if (was) q("SELECT id FROM orders WHERE client_id=? AND paid_at IS NULL AND status IN ('desk','await')").all(was.id).forEach((o) => core.cancelOrder(o.id, { cid: was.id }));
      turn += 1; rev += 1; if (core.byTg(guest().id)) { core.unlink(core.byTg(guest().id).id); } chats.delete(guest().id); return view('client');
    },
  };
  // власник уже давно в боті: меню на місці, а перше непрочитане буде вже про клуб
  does.start({ who: 'owner' }).then(() => { chatOf(OWNER).seen = rev; }, (e) => console.error('phone:', e.message));
  const run = (name, b = {}) => (Object.prototype.hasOwnProperty.call(does, name) ? does[name](b) : undefined);
  return { run, push, steps, bot, settled: () => line };
}
module.exports = { makePhone, OWNER, GUESTS, RULES };

};
MODS["bot"] = (require, module, exports) => {
'use strict';
const fs = require('fs');
const path = require('path');
const { Bot, Keyboard, InlineKeyboard, InputFile } = require('grammy');
const { clientOptions, download } = require('./telegram-net');
const { makeChat } = require('./chat');
const { makeDesk } = require('./desk-chat');
const { readClients } = require('./import');
const { barcodePng } = require('./barcode');
const { SOURCES } = require('./core');
const { UserError } = require('./errors');

const WELCOME = path.join(__dirname, '..', 'public', 'img', 'welcome.jpg');
const ASK_NAME = 'Напиши правильні ім’я та прізвище у відповідь на це повідомлення';
const ASK_FIX = 'Опиши, що записано неправильно (телефон, абонемент, термін), у відповідь на це повідомлення';
const askReply = (id) => `Напиши клієнту відповідь на звернення №${id} у відповідь на це повідомлення`;
const ASK_NEW = 'Напиши ім’я, прізвище й телефон клієнта у відповідь на це повідомлення. Приклад: Іван Петренко 050 111 22 33. Щоб знайти клієнта, вистачить останніх 4 цифр номера, прізвища або коду зі штрих-коду.';
const ASK_FULL = 'Напиши своє повне ім’я та прізвище, як у документах. Приклад: Іван Петренко';
const BAR = 'Бар 🥤';
const DESK = 'Рецепція 🖥';
const NUM = 'Цифри 📊';
const CODE = 'Штрих-код 🆔';
const pairs = (a) => a.reduce((r, x, n) => (n % 2 ? r[r.length - 1].push(x) : r.push([x]), r), []);
/** Робоче зверху: на комп'ютері Telegram показує лише чотири ряди, решту треба гортати. Без запису в зал розклад не потрібен, без сканера не потрібен штрих-код. */
const rowsFor = ({ open, bar, code, coach }, role) => {
  const own = ['Абонементи 🛒', 'Мої абонементи 🎫'], seen = ['Мої тренування ✅', 'Профіль 👤'];
  const who = coach ? ['Тренери 💪'] : [], items = open ? ['Розклад 🗓', ...who, ...own, ...seen, 'Налаштування ⚙️'] : [...own, ...who, ...seen];
  if (code) items.push(CODE);
  if (!open) items.push('Налаштування ⚙️');
  const extra = bar ? [BAR] : [];
  if (role === 'owner') return [[DESK, NUM], ...pairs([...items, ...extra])];
  if (role) return [[DESK, ...(bar ? extra : items.length % 2 ? [items.pop()] : [])], ...pairs(items)];
  return pairs([...items, ...extra]);
};

/** Довгі правила не влазять в одне повідомлення: ріжемо по абзацах. */
function pieces(text, max = 3500) {
  const out = [''];
  for (const line of String(text).split('\n')) {
    for (let s = line; ; s = s.slice(max)) {
      if ((out[out.length - 1] + '\n' + s.slice(0, max)).length > max) out.push('');
      out[out.length - 1] += (out[out.length - 1] ? '\n' : '') + s.slice(0, max);
      if (s.length <= max) break;
    }
  }
  return out.map((x) => x.trim()).filter(Boolean);
}

function makeBot(cfg, core, invoiceFor = async () => null, { importer = null, getFile = null, office = null, boss = null, online = () => !!cfg.publicUrl } = {}) {
  const bot = new Bot(cfg.botToken, clientOptions(cfg.tgIp));
  const chat = makeChat(core, { online }), desk = makeDesk(core, importer, office);
  const files = new Map(); // файл клієнтів чекає на підтвердження
  const priv = bot.chatType('private');
  const isStaff = (id) => !!core.role(id), isOwner = (id) => !!boss && core.role(id) === 'owner';
  const openApp = (ctx, text, label, start) => (cfg.publicUrl ? ctx.reply(text, { reply_markup: app(label, start) }) : ctx.reply('Застосунок тимчасово недоступний. Меню в чаті працює.'));
  const app = (label, start) => new InlineKeyboard().webApp(label, start ? `${cfg.publicUrl}/?start=${start}` : cfg.publicUrl);
  const show = (ctx, s) => ctx.reply(s.text, { parse_mode: 'HTML', reply_markup: s.kb });
  let photoId = null;

  // ---------- вхід ----------
  const askPhone = (ctx, text) => ctx.reply(text, { reply_markup: new Keyboard().requestContact('📱 Увійти').resized() });
  async function hello(ctx) {
    const text = 'Вітаємо в LEVEL NINE!\nНатисни «Увійти» й дозволь доступ до номера телефону, щоб ми знайшли твої абонементи.';
    const reply_markup = new Keyboard().requestContact('📱 Увійти').resized();
    if (!photoId && !fs.existsSync(WELCOME)) return askPhone(ctx, text);
    const m = await ctx.replyWithPhoto(photoId || new InputFile(WELCOME), { caption: text, reply_markup });
    photoId = m.photo?.at(-1)?.file_id || photoId; // далі Telegram бере картинку зі свого сховища
    return m;
  }
  async function rules(ctx) {
    const { rules: text, rulesUrl, privacyUrl } = core.club(), kb = new InlineKeyboard();
    if (!text && rulesUrl) kb.url('Правила клубу', rulesUrl).row();
    if (privacyUrl) kb.url('Політика конфіденційності', privacyUrl).row();
    kb.text('Приймаю правила', 'accept');
    const list = ['Щоб продовжити, ознайомся з правилами клубу й прийми їх:', ...(text ? pieces(text) : [])];
    if (!text) return ctx.reply(list[0], { reply_markup: kb });
    for (let i = 0; i < list.length; i += 1) await ctx.reply(list[i], i === list.length - 1 ? { reply_markup: kb } : {});
    return null;
  }
  const askSource = (ctx) => { const kb = new InlineKeyboard(); SOURCES.forEach(([k, t]) => kb.text(t, `src:${k}`).row()); return ctx.reply('Звідки ти дізнався про нас?', { reply_markup: kb }); };
  function menu(ctx, text = 'Обери розділ у нижньому меню. Якщо меню не видно, розгорни його.') {
    const kb = new Keyboard(); rowsFor({ open: chat.open(), bar: chat.hasShop(), code: scanner(), coach: core.trainers().length > 0 }, isOwner(ctx.from.id) ? 'owner' : core.role(ctx.from.id) && 'desk').forEach((r) => { r.forEach((b) => kb.text(b)); kb.row(); });
    return ctx.reply(text, { reply_markup: kb.resized().persistent() });
  }
  const scanner = () => core.settings.get().scanner;
  /** Клієнт, який уже може користуватися меню. Інакше показує потрібний крок входу. */
  async function ready(ctx) {
    const c = core.byTg(ctx.from.id);
    if (!c) { await hello(ctx); return null; }
    if (!c.name_by) { await ctx.reply(ASK_FULL); return null; }
    if (!c.accepted) { await rules(ctx); return null; }
    return c;
  }

  /** Після імені: правила, звідки дізнався, меню. */
  const next = (ctx, c) => (!c.accepted ? rules(ctx) : !c.source ? askSource(ctx) : menu(ctx));

  priv.command('id', (ctx) => ctx.reply(String(ctx.from.id)));
  priv.command(['start', 'menu'], async (ctx) => { const c = await ready(ctx); if (c) await menu(ctx, [`Вітаємо, ${c.name}!`, chat.brief(c), 'Обери розділ у нижньому меню.'].filter(Boolean).join('\n')); });
  priv.on('message:contact', async (ctx) => {
    const k = ctx.message.contact;
    if (k.user_id !== ctx.from.id) return ctx.reply('Потрібен твій власний номер. Натисни кнопку «Увійти»');
    if (importer) importer.pull(k.phone_number, core.byTg(ctx.from.id)); // є у списку з Instasport: картка заповниться сама
    const c = core.register(ctx.from.id, k.phone_number, [k.first_name, k.last_name].filter(Boolean).join(' '));
    if (!c.name_by) return ctx.reply(`Твого номера ще немає в базі клубу.\n\n${ASK_FULL}`, { reply_markup: { remove_keyboard: true } });
    await ctx.reply(`Вітаємо, ${c.name}!`, { reply_markup: { remove_keyboard: true } });
    return next(ctx, c);
  });

  // ---------- нижнє меню ----------
  const screens = {
    Розклад: (ctx, c) => (chat.open() ? show(ctx, chat.calendar(c, 'g')) : menu(ctx, `Записуватися не треба: приходь, коли зручно.\nЗал працює ${chat.hours()}.`)), Тренери: (ctx) => show(ctx, chat.trainers()),
    Абонементи: (ctx, c) => show(ctx, chat.plans(c)), 'Мої абонементи': (ctx, c) => show(ctx, chat.mine(c)),
    'Мої тренування': (ctx, c) => show(ctx, chat.my(c)), Профіль: (ctx, c) => show(ctx, chat.profile(c)), Налаштування: (ctx, c) => show(ctx, chat.settings(c)),
    'Штрих-код': (ctx, c) => (!scanner() ? menu(ctx, 'Код більше не потрібен: на рецепції назви останні 4 цифри свого номера.') : ctx.replyWithPhoto(new InputFile(barcodePng(c.code), 'code.png'), { caption: `${c.name}\nПокажи код на рецепції` })),
    Бар: (ctx, c) => show(ctx, chat.shop(c)),
    Цифри: (ctx) => (isOwner(ctx.from.id) ? show(ctx, boss.numbers()) : menu(ctx)),
    Рецепція: async (ctx) => {
      if (!isStaff(ctx.from.id)) return menu(ctx);
      if (cfg.publicUrl) await openApp(ctx, 'Робочий екран рецепції та власника', 'Відкрити');
      return show(ctx, desk.home());
    },
  };
  const key = (t) => String(t || '').replace(/[^\p{L}\s-]/gu, '').trim();
  const screenOf = (t) => Object.prototype.hasOwnProperty.call(screens, key(t)) && screens[key(t)];
  // рецепція надсилає список клієнтів з Instasport
  priv.on('message:document', async (ctx, go) => {
    const d = ctx.message.document;
    if (!importer || !isStaff(ctx.from.id)) return go();
    if (core.bridge.backend !== 'instasport') return ctx.reply('Ми вже працюємо на своїй базі, список з Instasport більше не потрібен');
    if (!/\.xlsx?$/i.test(d.file_name || '')) return ctx.reply('Потрібен файл XLS зі сторінки «Клієнти» в Instasport');
    try {
      const rows = readClients(await (getFile ? getFile(ctx) : ctx.getFile().then((f) => download(cfg.botToken, f.file_path, cfg.tgIp))));
      files.set(ctx.from.id, rows);
      return await ctx.reply(desk.summary(importer.preview(rows)), { parse_mode: 'HTML', reply_markup: new InlineKeyboard().text('Завантажити в базу', 'a:load').text('Скасувати', 'a:drop') });
    } catch (e) {
      if (!(e instanceof UserError)) console.error('file:', e.message);
      return ctx.reply(e instanceof UserError ? e.message : 'Файл не завантажився. Надішли його ще раз');
    }
  });
  priv.on('message', async (ctx) => {
    const text = ctx.message.text, re = ctx.message.reply_to_message, mine = re && re.from?.id === ctx.me.id;
    const raw = core.byTg(ctx.from.id);
    if (raw && !raw.name_by && text) {
      if (screenOf(text)) return ctx.reply(ASK_FULL); // «Мої абонементи» теж схоже на ім'я та прізвище
      try { const c = core.setName(raw.id, text); await ctx.reply(`Вітаємо, ${c.name}!`); return await next(ctx, c); } catch (e) { if (e instanceof UserError) return ctx.reply(e.message); throw e; }
    }
    const c = await ready(ctx);
    if (!c) return null;
    if (text && mine && re.text === ASK_NEW && isStaff(ctx.from.id)) {
      try { return await show(ctx, desk.addClient(text, ctx.from.id)); } catch (e) { if (e instanceof UserError) return ctx.reply(e.message); throw e; }
    }
    if (text && mine && isOwner(ctx.from.id)) {
      try { const s = boss.castText(ctx.from.id, re.text, text); if (s) return await show(ctx, s); } catch (e) { if (e instanceof UserError) return ctx.reply(e.message); throw e; }
    }
    const about = text && mine && isStaff(ctx.from.id) && /№(\d+)/.exec(re.text || '');
    if (about && re.text === askReply(about[1])) {
      try { core.closeAsk(Number(about[1]), ctx.from.id, { reply: text }); return await show(ctx, desk.done('✅ Відповідь надіслано клієнту')); } catch (e) { if (e instanceof UserError) return ctx.reply(e.message); throw e; }
    }
    if (text && mine && (re.text === ASK_NAME || re.text === ASK_FIX)) {
      try { core.ask(c.id, re.text === ASK_NAME ? 'name' : 'other', text); return await menu(ctx, '✅ Передали на рецепцію. Напишемо, щойно перевірять.'); } catch (e) { if (e instanceof UserError) return ctx.reply(e.message); throw e; }
    }
    const f = screenOf(text);
    // рецепція пише «5363» чи «Петренко» просто в чат; нового клієнта так не додати, для цього є кнопка
    if (!f && text && isStaff(ctx.from.id) && (/^[\d\s()+-]+$/.test(text) || /^[\p{L}\s'’ʼ-]+$/u.test(text))) {
      try { return await show(ctx, desk.addClient(text, ctx.from.id)); } catch (e) { if (e instanceof UserError) return ctx.reply(e.message); throw e; }
    }
    return f ? f(ctx, c) : menu(ctx);
  });

  // ---------- кнопки під повідомленнями ----------
  const draw = (ctx, s) => ctx.editMessageText(s.text, { parse_mode: 'HTML', reply_markup: s.kb }).catch((e) => { if (!/not modified/.test(e.description || '')) throw e; });
  const payLink = async (ctx, o) => { const url = await invoiceFor(o); await draw(ctx, chat.payCard(o, url.startsWith('/') ? cfg.publicUrl + url : url)); };
  async function payBar(ctx, c, table) {
    if (!online()) throw new UserError('Онлайн-оплата тимчасово недоступна. Обери оплату на барі');
    await payLink(ctx, chat.buy(c, 'online', table));
    chat.emptyCart(c);
  }
  const special = {
    async accept(ctx, c) {
      core.accept(c.id);
      await ctx.editMessageReplyMarkup().catch(() => {});
      await (c.source ? menu(ctx) : askSource(ctx));
    },
    async src(ctx, c, k) { core.setSource(c.id, k); await ctx.editMessageText('Дякуємо! 🙌'); await menu(ctx); },
    async fix(ctx) { await ctx.reply(ASK_FIX, { reply_markup: { force_reply: true, input_field_placeholder: 'Що виправити' } }); },
    async name(ctx) { await ctx.reply(ASK_NAME, { reply_markup: { force_reply: true, input_field_placeholder: 'Ім’я та прізвище' } }); },
    async rules(ctx) { for (const t of pieces(core.club().rules || 'Правила ще не додали')) await ctx.reply(t); },
    async o(ctx, c, id) {
      if (!online()) throw new UserError('Онлайн-оплата тимчасово недоступна. Обери оплату на рецепції');
      await payLink(ctx, core.orderPlan(c.id, Number(id), 'online'));
    },
    async outt(ctx, c) { core.unlink(c.id); await ctx.editMessageText('Ти вийшов із бота'); await askPhone(ctx, 'Щоб повернутися, натисни «Увійти».'); },
  };
  const oops = (ctx, e) => {
    if (!(e instanceof UserError)) console.error('bot:', e.description || e.message);
    return ctx.answerCallbackQuery({ text: e instanceof UserError ? e.message : 'Не вийшло. Спробуй ще раз', show_alert: true }).catch(() => {});
  };
  async function staffPress(ctx, data) {
    if (!isStaff(ctx.from.id)) return ctx.answerCallbackQuery({ text: 'Це кнопка рецепції', show_alert: true });
    try {
      if (data === 'a:new') await ctx.reply(ASK_NEW, { reply_markup: { force_reply: true, input_field_placeholder: 'Ім’я прізвище телефон' } });
      else if (data.startsWith('a:reply:')) { const a = core.openAsk(Number(data.slice(8)), 'other'); await ctx.reply(askReply(a.id), { reply_markup: { force_reply: true, input_field_placeholder: 'Відповідь клієнту' } }); }
      else if (data === 'a:drop') { files.delete(ctx.from.id); await draw(ctx, desk.done('Файл не завантажено')); }
      else if (data === 'a:load') {
        const rows = files.get(ctx.from.id);
        if (!rows) throw new UserError('Надішли файл ще раз');
        if (core.bridge.backend !== 'instasport') throw new UserError('Ми вже працюємо на своїй базі');
        const s = importer.apply(rows);
        files.delete(ctx.from.id);
        await draw(ctx, desk.done(`✅ Список завантажено\nОновлено: ${s.known}\nЧекають на реєстрацію: ${s.listed - s.known}`));
      } else { const s = desk.press(data, ctx.from.id); if (s) await draw(ctx, s); }
      return await ctx.answerCallbackQuery();
    } catch (e) { return oops(ctx, e); }
  }
  async function bossPress(ctx, data) {
    if (!isOwner(ctx.from.id)) return ctx.answerCallbackQuery({ text: 'Це бачить лише власник', show_alert: true });
    try {
      if (data.startsWith('w:to:')) await ctx.reply(boss.castAsk(data.slice(5)), { reply_markup: { force_reply: true, input_field_placeholder: 'Текст розсилки' } });
      else {
        const s = boss.press(data, ctx.from.id);
        if (s) await draw(ctx, s);
        if (s && s.tell) await ctx.api.sendMessage(s.tell.id, s.tell.text).catch((e) => console.error('role:', e.description || e.message));
      }
      return await ctx.answerCallbackQuery();
    } catch (e) { return oops(ctx, e); }
  }
  bot.on('callback_query:data', async (ctx) => {
    if (ctx.chat?.type !== 'private') return ctx.answerCallbackQuery();
    const data = ctx.callbackQuery.data, [a, x] = data.split(':');
    if (data === '-') return ctx.answerCallbackQuery();
    if (a === 'a') return staffPress(ctx, data);
    if (a === 'w') return bossPress(ctx, data);
    const c = core.byTg(ctx.from.id);
    if (!c) { await ctx.answerCallbackQuery(); return hello(ctx); }
    if (!c.name_by) { await ctx.answerCallbackQuery(); return ctx.reply(ASK_FULL); }
    if (!c.accepted && a !== 'accept') { await ctx.answerCallbackQuery(); return rules(ctx); }
    try {
      const bar = /^(st|so):online(?::(\d+))?$/.exec(data);
      if (bar && (bar[1] === 'so' || !chat.needTable())) await payBar(ctx, c, bar[2]);
      else if (Object.prototype.hasOwnProperty.call(special, a)) await special[a](ctx, c, x);
      else { const s = chat.press(c, data); if (s) await draw(ctx, s); }
      return await ctx.answerCallbackQuery();
    } catch (e) { return oops(ctx, e); }
  });
  bot.catch((e) => console.error('bot:', e.error?.description || e.error?.message || e.message));
  return bot;
}

/** Кнопка-посилання { text, url } або ряди кнопок рецепції [[[назва, дія]]]. */
function markup(b) {
  if (!b) return {};
  const kb = new InlineKeyboard();
  if (Array.isArray(b)) b.forEach((r) => { r.forEach(([t, d]) => kb.text(t, d)); kb.row(); }); else kb.url(b.text, b.url);
  return { reply_markup: kb };
}
/** Черга повідомлень: Telegram дозволяє близько 30 на секунду. */
function makeSender(getBot) {
  const queue = [];
  let busy = false;
  async function run() {
    if (busy) return;
    busy = true;
    while (queue.length) {
      const { id, text, button, silent, tries = 0 } = queue.shift();
      try {
        await getBot().api.sendMessage(id, text, { ...markup(button), ...(silent ? { disable_notification: true } : {}) });
      } catch (e) {
        const wait = e.parameters?.retry_after;
        if (wait && tries < 3) {
          queue.unshift({ id, text, button, silent, tries: tries + 1 });
          await new Promise((r) => setTimeout(r, wait * 1000));
        } else console.error('send', id, e.description || e.message);
      }
      await new Promise((r) => setTimeout(r, 40));
    }
    busy = false;
  }
  return (id, text, button, { silent = false } = {}) => { queue.push({ id, text, button, silent }); run(); };
}
module.exports = { makeBot, makeSender, markup, pieces };

};
MODS["telegram-net"] = (require, module, exports) => {
module.exports = { clientOptions: () => ({}), download() { throw new Error("немає мережі"); } };
};
MODS["chat"] = (require, module, exports) => {
'use strict';
const { InlineKeyboard } = require('grammy');
const T = require('./time');
const { money } = require('./instasport');
const { UserError } = require('./errors');

const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const DAYS = ['понеділок', 'вівторок', 'середа', 'четвер', 'п’ятниця', 'субота', 'неділя'];
const MONTHS = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
const OF = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const wd = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;
const nice = (d) => `${DAYS[wd(d)]}, ${Number(d.slice(8))} ${OF[Number(d.slice(5, 7)) - 1]}`;
const short = (d) => `${d.slice(8)}.${d.slice(5, 7)}`;
const plural = (n, a, b, c) => { const x = n % 100, y = n % 10; return x > 10 && x < 20 ? c : y === 1 ? a : y > 1 && y < 5 ? b : c; };
const days = (n) => `${n} ${plural(n, 'день', 'дні', 'днів')}`;
const visits = (n) => `${n} ${plural(n, 'заняття', 'заняття', 'занять')}`;
const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const bar = (part) => { const n = Math.max(0, Math.min(10, Math.round(part * 10))); return '▰'.repeat(n) + '▱'.repeat(10 - n); };
const KB = () => new InlineKeyboard();
/** Кнопки рядами по n штук. */
const rows = (kb, list, n) => { list.forEach(([t, d], i) => { kb.text(t, d); if (i % n === n - 1) kb.row(); }); return kb.row(); };

/**
 * Екрани чату. Кожна функція повертає { text, kb } і не знає про Telegram,
 * тому все меню можна перевірити тестами.
 */
function makeChat(core, { online = () => true } = {}) {
  const plan = (id) => core.plans().find((p) => p.id === Number(id)) || fail('Такого абонемента вже немає');
  const trainer = (id) => core.trainers().find((t) => t.id === Number(id)) || fail('Тренера не знайдено');
  const fail = (m) => { throw new UserError(m); };
  const own = (c, id) => core.memberships(c.id).find((m) => m.id === Number(id)) || fail('Абонемент не знайдено');
  const open = () => core.settings.get().gymBooking;
  const hours = () => { const { weekday, weekend } = core.settings.get(), h = (x) => x.replace('-', ' – '); return weekday === weekend ? `щодня ${h(weekday)}` : `у будні ${h(weekday)}, у вихідні ${h(weekend)}`; };
  const who = (k) => (k === 'g' && !open() ? fail('Записуватися в зал не треба: приходь, коли зручно') : k === 'g' ? { kind: 'gym', title: 'Тренажерний зал', about: '' } : (({ id, name, about }) => ({ kind: 'personal', trainerId: id, title: name, about }))(trainer(k)));
  const free = (w, d) => core.slots(w.kind, d, w.trainerId).filter((s) => s.free > 0);

  // ---------- розклад ----------
  function calendar(c, k, month) {
    const w = who(k), t = core.today(), last = T.addDays(t, core.settings.get().daysAhead);
    const m = /^\d{4}-\d{2}$/.test(month || '') && month >= t.slice(0, 7) && month <= last.slice(0, 7) ? month : t.slice(0, 7);
    const mine = new Set(core.bookings(c.id).filter((b) => (k === 'g' ? b.kind === 'gym' : b.trainer_id === w.trainerId)).map((b) => b.date));
    const kb = KB().text(`${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`, '-').row();
    WD.forEach((d) => kb.text(d, '-')); kb.row();
    let open = 0;
    // показуємо лише тижні, у які можна записатися
    for (let mon = T.addDays(m + '-01', -wd(m + '-01')); mon.slice(0, 7) <= m && mon <= last; mon = T.addDays(mon, 7)) {
      if (T.addDays(mon, 6) < t) continue;
      for (let i = 0; i < 7; i += 1) {
        const d = T.addDays(mon, i), n = String(Number(d.slice(8)));
        if (d.slice(0, 7) !== m || d < t || d > last) kb.text(' ', '-');
        else if (mine.has(d)) { kb.text(`✓ ${n}`, 'my'); open += 1; } else if (free(w, d).length) { kb.text(d === t ? `|${n}|` : n, `d:${k}:${d}`); open += 1; } else kb.text(' ', '-');
      }
      kb.row();
    }
    if (m > t.slice(0, 7)) kb.text('‹', `c:${k}:${t.slice(0, 7)}`);
    else if (last.slice(0, 7) > m) kb.text(`${MONTHS[Number(last.slice(5, 7)) - 1]} ›`, `c:${k}:${last.slice(0, 7)}`);
    kb.row();
    if (k !== 'g') kb.text('‹ Усі тренери', 'trainers');
    const about = w.about ? `\n${esc(w.about)}` : '';
    return { text: `<b>${esc(w.title)}</b>${about}\n\n${open ? 'Обери дату' : 'На цей місяць вільного часу немає'}`, kb };
  }
  function day(c, k, d) {
    const w = who(k), head = `<b>${esc(w.title)}</b>\n${cap(nice(d))}`, back = [`‹ Інша дата`, `c:${k}:${d.slice(0, 7)}`];
    const no = k === 'g' && core.gymBlock(c.id, d);
    if (no) return { text: `${head}\n\n${no}`, kb: KB().text(/абонемента/.test(no) ? 'Обрати абонемент' : 'Мої тренування', /абонемента/.test(no) ? 'plans' : 'my').row().text(...back) };
    const list = free(w, d);
    return { text: `${head}\n\n${list.length ? 'Обери час' : 'Вільного часу вже немає'}`, kb: rows(KB(), list.map((s) => [s.time, `t:${k}:${d}:${s.time}`]), 4).text(...back) };
  }
  function slot(c, k, d, time) {
    const w = who(k), gym = k === 'g';
    const note = gym ? `Скасувати можна не пізніше ніж за ${core.settings.get().cancelHours} год до початку.` : 'Тренер підтвердить час, і ми напишемо тобі. Оплата на рецепції.';
    return { text: `<b>${esc(w.title)}</b>\n${cap(nice(d))} о ${time}\n\n${note}`, kb: KB().text(gym ? 'Записатися' : 'Надіслати заявку', `b:${k}:${d}:${time}`).row().text('‹ Інший час', `d:${k}:${d}`) };
  }
  function book(c, k, d, time) {
    const w = who(k), r = core.book(c.id, { kind: w.kind, date: d, time, trainerId: w.trainerId });
    return { text: `${r.status === 'booked' ? '✅ Тебе записано' : '🕓 Заявку надіслано тренеру'}\n\n<b>${esc(w.title)}</b>\n${cap(nice(d))} о ${time}`, kb: KB().text('Мої тренування', 'my') };
  }
  function trainers() {
    const list = core.trainers();
    return list.length ? { text: 'Обери тренера', kb: rows(KB(), list.map((t) => [t.name, `c:${t.id}`]), 1) } : { text: 'Тренерів ще не додали', kb: KB() };
  }
  function my(c) {
    const list = core.bookings(c.id), kb = KB(), been = core.visitDays(c.id, core.today().slice(0, 7));
    const month = `<b>${MONTHS[Number(core.today().slice(5, 7)) - 1]}</b>\n${been.length ? `${been.length} ${plural(been.length, 'тренування', 'тренування', 'тренувань')}: ${been.map((d) => Number(d.slice(8))).join(', ')}` : 'Тренувань ще не було'}`;
    if (!list.length) return { text: `${month}${open() || core.trainers().length ? `\n\nЗаписів ${open() ? '' : 'до тренера '}немає` : ''}`, kb: open() ? kb.text('Записатися', 'c:g') : core.trainers().length ? kb.text('Записатися до тренера', 'trainers') : kb };
    list.filter((b) => b.canCancel).forEach((b) => kb.text(`Скасувати ${short(b.date)} о ${b.time}`, `x:${b.id}`).row());
    return { text: `${month}\n\n<b>Попереду</b>\n` + list.map((b) => `${cap(nice(b.date))} о <b>${b.time}</b>\n${b.kind === 'gym' ? 'Тренажерний зал' : esc(b.trainer)}${b.status === 'request' ? ' · чекає підтвердження' : ''}`).join('\n\n'), kb };
  }
  function askCancel(c, id) {
    const b = core.bookings(c.id).find((x) => x.id === Number(id)) || fail('Запис не знайдено');
    return { text: `Скасувати запис?\n\n<b>${b.kind === 'gym' ? 'Тренажерний зал' : esc(b.trainer)}</b>\n${cap(nice(b.date))} о ${b.time}`, kb: KB().text('Так, скасувати', `xx:${b.id}`).row().text('‹ Залишити', 'my') };
  }

  // ---------- абонементи ----------
  function plans(c, g) {
    const all = core.plans(), groups = [...new Set(all.map((p) => p.grp))], i = groups[Number(g)] ? Number(g) : 0;
    const kb = groups.length > 1 ? rows(KB(), groups.map((x, n) => [n === i ? `• ${x} •` : x, `plans:${n}`]), 2) : KB();
    all.filter((p) => p.grp === groups[i]).forEach((p) => kb.text(`${p.name} — ${p.price ? money(p.price) : 'безкоштовно'}`, `p:${p.id}`).row());
    return { text: all.length ? `<b>${esc(groups[i])}</b>\nОбери абонемент` : 'Абонементів ще не додали', kb };
  }
  function planCard(c, id) {
    const p = plan(id), from = core.startOf(c.id, p), g = [...new Set(core.plans().map((x) => x.grp))].indexOf(p.grp);
    const facts = [p.visits ? visits(p.visits) : 'Безлімітні відвідування', `Діє ${days(p.days)}: ${T.ua(from)} – ${T.ua(T.addDays(from, p.days - 1))}`];
    if (p.freeze_count) facts.push(`Заморозка: ${p.freeze_count} × до ${days(p.freeze_days)}`);
    if (p.people > 1) facts.push('Оформлюємо на рецепції, бо потрібні дані всіх учасників');
    const kb = KB();
    if (!p.desk_only && p.price && online()) kb.text(`Сплатити ${money(p.price)} онлайн`, `o:${p.id}`).row();
    kb.text(p.trial ? 'Записатися на пробне' : 'Оплачу на рецепції', `r:${p.id}`).row().text('‹ Усі абонементи', `plans:${g}`);
    return { text: `<b>${esc(p.name)}</b>\n${esc(p.sub)}\n\n${facts.join('\n')}\n\n<b>${p.price ? money(p.price) : 'Безкоштовно'}</b>`, kb };
  }
  function orderDesk(c, id) {
    const o = core.orderPlan(c.id, Number(id), 'desk');
    return { text: `🟡 Заявка №${o.id}\n\n<b>${esc(o.title)}</b>\n${o.total ? money(o.total) + ', оплата на рецепції' : 'Підійди на рецепцію, коли прийдеш'}`, kb: KB().text('Скасувати заявку', `co:${o.id}`) };
  }
  const payCard = (o, url) => ({ text: `Замовлення №${o.id}\n\n<b>${esc(o.title)}</b>\n${money(o.total)}\n\n${o.kind === 'bar' ? 'Щойно оплата пройде, бар побачить замовлення.' : 'Після оплати абонемент з’явиться сам, протягом хвилини.'}`, kb: KB().url(`Сплатити ${money(o.total)}`, url).row().text('Скасувати', `co:${o.id}`) });
  function cancelOrder(c, id) {
    const o = core.cancelOrder(Number(id), { cid: c.id });
    return { text: `Замовлення №${o.id} скасовано`, kb: o.kind === 'bar' ? KB().text('Бар', 's') : KB().text('Абонементи', 'plans') };
  }
  const NAME = { active: '🟢 Діє', frozen: '🧊 Заморожений', waiting: '🕓 Почнеться після чинного' };
  function mine(c) {
    const list = core.memberships(c.id).filter((m) => NAME[m.status]).reverse(), kb = KB();
    if (!list.length) return { text: 'У тебе немає чинних абонементів', kb: kb.text('Обрати абонемент', 'plans') };
    const text = list.map((m) => {
      const left = m.status === 'waiting' ? '' : m.source === 'instasport' && core.plans().some((p) => p.id === m.plan_id && p.visits) ? '\nСкільки занять лишилось, підкаже рецепція' : m.visits_left != null ? `\nЛишилось <b>${visits(m.visits_left)}</b>` : `\n${bar(m.daysLeft / m.total)}  <b>${days(m.daysLeft)}</b>`;
      if (m.status === 'active' && m.freezes_left) kb.text(list.length > 1 ? `Заморозити «${m.name}»` : 'Заморозити', `f:${m.id}`).row();
      if (m.status === 'frozen') kb.text('Розморозити зараз', `u:${m.id}`).row();
      return `<b>${esc(m.name)}</b>\n${NAME[m.status]}${m.status === 'frozen' ? ` до ${T.ua(m.frozen_to)}` : ''}\n${T.ua(m.starts)} – ${T.ua(m.ends)}${left}${m.freezes_left ? `\nЗаморозок лишилось: ${m.freezes_left}` : ''}`;
    }).join('\n\n');
    return { text, kb };
  }
  function freeze(c, id) {
    const m = own(c, id), list = [...new Set([3, 5, 7, 10, m.freeze_days].filter((n) => n <= m.freeze_days))].sort((a, b) => a - b);
    return { text: `<b>Заморозити «${esc(m.name)}»</b>\n\nЗ сьогодні, на скільки днів? Абонемент продовжиться на стільки ж.`, kb: rows(KB(), list.map((n) => [days(n), `ff:${m.id}:${n}`]), 3).text('‹ Назад', 'mine') };
  }

  // ---------- бар ----------
  const carts = new Map(); // кошик живе, поки працює бот: замовлення короткі
  const cartOf = (c) => { const now = new Map(core.products().map((p) => [p.id, p])), m = carts.get(c.id) || new Map(); for (const [id, n] of m) { const p = now.get(id); if (!p) m.delete(id); else if (n > p.stock) m.set(id, p.stock); } return [...m].map(([id, n]) => ({ p: now.get(id), n })); };
  const total = (l) => l.reduce((s, x) => s + x.n * x.p.price, 0);
  const cartButton = (kb, l) => (l.length ? kb.text(`🧺 Кошик: ${money(total(l))}`, 'sk').row() : kb);
  function shop(c) {
    const cats = [...new Set(core.products().map((p) => p.cat))], kb = rows(KB(), cats.map((x, i) => [x, `sc:${i}`]), 2);
    return { text: cats.length ? '<b>Бар</b>\nОбери розділ' : 'Бар поки порожній', kb: cartButton(kb, cartOf(c)) };
  }
  function shelf(c, i) {
    const all = core.products(), cats = [...new Set(all.map((p) => p.cat))], cat = cats[Number(i)];
    if (!cat) return shop(c);
    const l = cartOf(c), kb = KB(), have = (id) => (l.find((x) => x.p.id === id) || { n: 0 }).n;
    all.filter((p) => p.cat === cat).slice(0, 60).forEach((p) => kb.text(`${have(p.id) ? `✓${have(p.id)}  ` : ''}${p.name} — ${money(p.price)}`, `sa:${Number(i)}:${p.id}`).row());
    return { text: `<b>${esc(cat)}</b>\nНатисни на товар, щоб додати в кошик`, kb: cartButton(kb, l).text('‹ Усі розділи', 's') };
  }
  function put(c, id, d) {
    const p = core.products().find((x) => x.id === Number(id)), m = carts.get(c.id) || new Map(), n = (m.get(Number(id)) || 0) + d;
    if (d > 0 && !p) fail('Цей товар щойно закінчився');
    if (d > 0 && n > Math.min(p.stock, 99)) fail(`Лишилось ${p.stock}`);
    if (d > 0 && !m.has(Number(id)) && m.size >= 30) fail('Кошик повний');
    if (n < 1) m.delete(Number(id)); else m.set(Number(id), n);
    carts.set(c.id, m);
  }
  function cart(c) {
    const l = cartOf(c), kb = KB();
    if (!l.length) return shop(c);
    l.forEach(({ p, n }) => kb.text('➖', `s-:${p.id}`).text(`${p.name} ×${n}`, '-').text('➕', `s+:${p.id}`).row());
    kb.text('Оплачу на барі', 'st:desk').row();
    if (online()) kb.text(`Сплатити ${money(total(l))} онлайн`, 'st:online').row();
    return { text: `<b>Кошик</b>\n${l.map(({ p, n }) => `${esc(p.name)} ×${n}: ${money(p.price * n)}`).join('\n')}\n\nРазом <b>${money(total(l))}</b>`, kb: kb.text('‹ Додати ще', 's') };
  }
  function tables(c, how) {
    const n = core.settings.get().tables || 0;
    if (!cartOf(c).length) return shop(c);
    return { text: 'Куди принести?', kb: rows(KB().text('Заберу на барі', `so:${how}:0`).row(), Array.from({ length: Math.min(n, 60) }, (_, i) => [`Столик ${i + 1}`, `so:${how}:${i + 1}`]), 3).text('‹ Кошик', 'sk') };
  }
  /** Оформити замовлення; для онлайн-оплати посилання додає bot.js. */
  function buy(c, how, table) {
    const l = cartOf(c); if (!l.length) fail('Кошик порожній');
    const o = core.orderBar(c.id, l.map(({ p, n }) => ({ id: p.id, qty: n })), how === 'online' ? 'online' : 'desk', Number(table) || null);
    if (how !== 'online') carts.delete(c.id); // онлайн кошик зникає, коли банк дав рахунок
    return o;
  }
  const emptyCart = (c) => carts.delete(c.id);
  const hasShop = () => core.products().length > 0;
  const needTable = () => (core.settings.get().tables || 0) > 0;
  const barCard = (o) => ({ text: `🟡 Замовлення №${o.id}\n\n${o.items.map((x) => `${esc(x.name)} ×${x.qty}`).join('\n')}\n\n<b>${money(o.total)}</b>, оплата на барі\n${o.table_no ? `Принесемо до столика ${o.table_no}` : 'Забери на барі'}`, kb: KB().text('Скасувати замовлення', `co:${o.id}`) });

  // ---------- профіль ----------
  function profile(c) {
    const wait = core.asks(c.id), m = core.current(c.id), n = core.visitsIn(c.id, core.today().slice(0, 7));
    const x = c.ext ? JSON.parse(c.ext) : {}, sum = (v) => Number(String(v || '').replace(/\s/g, '').replace(',', '.')) > 0;
    const club = [x.birth && `Дата народження: ${esc(x.birth)}`, x.since && `У клубі з ${esc(x.since)}`, x.visits && `Відвідувань за весь час: ${esc(x.visits)} (на ${T.ua(x.at)})`, sum(x.balance) && `На рахунку: ${esc(x.balance)} ₴`, sum(x.cashback) && `Кешбек: ${esc(x.cashback)} ₴`].filter(Boolean);
    return { text: `<b>${esc(c.name)}</b>\n${esc(c.phone)}${club.length ? '\n' + club.join('\n') : ''}\n\nАбонемент: ${m ? `${esc(m.name)}, до ${T.ua(m.ends)}${m.visits_left != null ? `, лишилось ${visits(m.visits_left)}` : ''}` : 'немає'}\nТренувань цього місяця: ${n}\nКод клієнта: <code>${esc(c.code)}</code>${wait.length ? `\n\n🕓 Рецепція перевіряє:\n${wait.map((a) => esc(a.kind === 'name' ? `ім’я «${a.text}»` : a.text)).join('\n')}` : ''}`, kb: KB().text('✏️ Попросити виправити ім’я', 'name').row().text('❗️ Інша помилка в даних', 'fix') };
  }
  /** Один рядок для привітання: скільки ще є за абонементом. */
  function brief(c) {
    const m = core.current(c.id);
    if (!m) return '';
    if (m.status === 'frozen') return `🧊 ${m.name}: заморожений до ${T.ua(m.frozen_to)}`;
    return `🟢 ${m.name}: ${m.visits_left != null ? `лишилось ${visits(m.visits_left)}` : `ще ${days(m.daysLeft)}`}, до ${T.ua(m.ends)}`;
  }
  function settings(c) {
    const { phone, address, rulesUrl, privacyUrl, rules } = core.club(), kb = KB();
    kb.text(c.notify ? '🔔 Повідомлення увімкнено' : '🔕 Повідомлення вимкнено', 'n').row();
    if (rules) kb.text('Правила клубу', 'rules').row(); else if (rulesUrl) kb.url('Правила клубу', rulesUrl).row();
    if (privacyUrl) kb.url('Політика конфіденційності', privacyUrl).row();
    kb.text('Вийти', 'out');
    return { text: `<b>Налаштування</b>\n\nКлуб: ${esc(address)}\n${esc(phone)}\nЗал працює ${hours()}\n\nНагадування приходять без звуку: скільки занять лишилось, коли закінчується абонемент, записи до тренера.`, kb };
  }
  const askOut = () => ({ text: 'Вийти з бота?\n\nАбонементи нікуди не подінуться. Щоб повернутися, поділись номером ще раз.', kb: KB().text('Так, вийти', 'outt').row().text('‹ Залишитись', 'settings') });

  /** Натиснута кнопка → новий екран для того самого повідомлення. */
  function press(c, data) {
    const [a, x, y, ...z] = data.split(':'), time = z.join(':');
    switch (a) {
      case 'c': return calendar(c, x, y);
      case 'd': return day(c, x, y);
      case 't': return slot(c, x, y, time);
      case 'b': return book(c, x, y, time);
      case 'trainers': return trainers();
      case 'my': return my(c);
      case 'x': return askCancel(c, x);
      case 'xx': core.cancelBooking(c.id, Number(x)); return my(c);
      case 'plans': return plans(c, x);
      case 'p': return planCard(c, x);
      case 'r': return orderDesk(c, x);
      case 'co': return cancelOrder(c, x);
      case 'mine': return mine(c);
      case 'f': return freeze(c, x);
      case 'ff': core.freeze(c.id, Number(x), Number(y)); return mine(c);
      case 'u': core.unfreeze(c.id, Number(x)); return mine(c);
      case 'settings': return settings(c);
      case 's': return shop(c);
      case 'sc': return shelf(c, x);
      case 'sa': put(c, y, 1); return shelf(c, x);
      case 'sk': return cart(c);
      case 's+': put(c, x, 1); return cart(c);
      case 's-': put(c, x, -1); return cart(c);
      case 'st': return needTable() ? tables(c, x) : barCard(buy(c, 'desk', 0));
      case 'so': return barCard(buy(c, 'desk', y));
      case 'n': core.setNotify(c.id, !c.notify); return settings(core.client(c.id));
      case 'out': return askOut();
      default: return null;
    }
  }
  return { open, hours, brief, online, shop, buy, emptyCart, hasShop, needTable, calendar, trainers, my, plans, mine, profile, settings, payCard, press };
}
module.exports = { makeChat, days, visits };

};
MODS["instasport"] = (require, module, exports) => {
'use strict';
/**
 * Міст до Instasport. Своя база записує все завжди, а цей файл вирішує, чи треба ще й
 * повідомити Instasport.
 *   backend = 'instasport'  кожна подія стає завданням для рецепції («внести в Instasport»);
 *   backend = 'own'         завдань немає, працює лише своя база.
 * Коли буде ключ API, сюди додається push(task) замість ручного виконання, решта коду не міняється.
 */
const { ua } = require('./time');

const money = (n) => n.toLocaleString('uk-UA').replace(/\u00a0/g, ' ') + ' ₴';
const TEXT = {
  sale: (d) => `Продати абонемент «${d.plan}» клієнту ${d.client}, ${d.phone}. Оплата: ${d.how}, ${money(d.total)}. Діє ${ua(d.starts)} – ${ua(d.ends)}.`,
  bar: (d) => `Провести продаж у барі: ${d.title}. ${money(d.total)}, ${d.how}. Клієнт ${d.client}.`,
  freeze: (d) => `Заморозити «${d.plan}» клієнту ${d.client}, ${d.phone}: ${ua(d.from)} – ${ua(d.to)}.`,
  unfreeze: (d) => `Розморозити «${d.plan}» клієнту ${d.client}, ${d.phone}. Новий кінець: ${ua(d.ends)}.`,
  refund: (d) => `Повернення: ${d.title}, ${money(d.total)} (${d.how}). Клієнт ${d.client}, ${d.phone}.`,
  name: (d) => `Виправити ім’я: ${d.old} → ${d.client}, ${d.phone}.`,
  unvisit: (d) => `Скасувати відвідування: ${d.client}, ${d.phone}, ${ua(d.date)}.`,
  adjust: (d) => `Змінити абонемент «${d.plan}» клієнту ${d.client}, ${d.phone}: до ${ua(d.ends)}${d.visits == null ? '' : `, занять лишилось ${d.visits}`}. Причина: ${d.why}.`,
  visit: (d) => `Відмітити відвідування: ${d.client}, ${d.phone}, ${ua(d.date)} о ${d.time}.`,
};

function makeBridge(db, { backend, clock }) {
  // режим лежить у базі: власник перемикає його один раз, у день переходу
  const mode = () => { const r = db.prepare("SELECT value FROM settings WHERE key='backend'").get(); return r ? JSON.parse(r.value) : backend; };
  return {
    get backend() { return mode(); },
    goOwn() {
      db.prepare("INSERT INTO settings(key,value) VALUES('backend','\"own\"') ON CONFLICT(key) DO UPDATE SET value=excluded.value").run();
      return db.prepare("UPDATE sync SET status='skip' WHERE status='todo'").run().changes;
    },
    push(kind, data) {
      if (mode() !== 'instasport') return;
      db.prepare('INSERT INTO sync(kind,text,data,created) VALUES(?,?,?,?)').run(kind, TEXT[kind](data), JSON.stringify(data), clock().toISOString());
    },
    todo: () => db.prepare("SELECT id,kind,text,created FROM sync WHERE status='todo' ORDER BY id").all(),
    done(id, by) {
      return db.prepare("UPDATE sync SET status='done', done_at=?, done_by=? WHERE id=? AND status='todo'").run(clock().toISOString(), String(by), id).changes === 1;
    },
  };
}
module.exports = { makeBridge, money };

};
MODS["desk-chat"] = (require, module, exports) => {
'use strict';
const { InlineKeyboard } = require('grammy');
const T = require('./time');
const { money } = require('./instasport');
const { UserError } = require('./errors');

const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const fail = (m) => { throw new UserError(m); };
const MAX = 8;

/** Рецепція в чаті: заявки, нові клієнти й список «внести в Instasport». Екрани як у chat.js: { text, kb }. */
function makeDesk(core, importer = null, office = null) {
  const note = (by, kind, text, o) => { if (office) office.team.note(String(by), kind, text, o); };
  const more = (list) => (list.length > MAX ? `\nі ще ${list.length - MAX}` : '');
  function home() {
    const s = core.adminState(), orders = s.orders, kb = new InlineKeyboard(), out = ['<b>Рецепція</b>'];
    out.push(orders.length ? '<b>Заявки</b>\n' + orders.slice(0, MAX).map((o) => `№${o.id} ${esc(o.name)}, ${esc(o.phone)}\n${o.kind === 'bar' ? '🥤 ' : ''}${esc(o.title)}, ${o.total ? money(o.total) : 'безкоштовно'}${o.status === 'paid' ? ', оплачено' : ''}`).join('\n') + more(orders) : 'Нових заявок немає');
    orders.slice(0, MAX).forEach((o) => kb.text(`Заявка №${o.id}`, `a:order:${o.id}`).row());
    if (s.requests.length) out.push('<b>До тренера</b>\n' + s.requests.slice(0, MAX).map((r) => `${esc(r.name)}, ${esc(r.phone)}\n${esc(r.trainer)}, ${T.ua(r.date)} о ${r.time}`).join('\n') + more(s.requests));
    s.requests.slice(0, MAX).forEach((r) => kb.text(`✓ ${T.ua(r.date).slice(0, 5)} ${r.time}`, `a:yes:${r.id}`).text('Не може', `a:busy:${r.id}`).row());
    const asks = core.asks();
    if (asks.length) out.push(`<b>Просять виправити</b>\n${asks.slice(0, MAX).map((a) => `№${a.id} ${esc(a.name)}`).join('\n')}${more(asks)}`);
    asks.slice(0, MAX).forEach((a) => kb.text(`${a.kind === 'name' ? '✏️' : '❗️'} Звернення №${a.id}`, `a:ask:${a.id}`).row());
    const gym = s.today.filter((b) => b.kind === 'gym'), coach = s.today.filter((b) => b.kind !== 'gym');
    if (coach.length) out.push('<b>Сьогодні з тренером</b>\n' + coach.map((b) => `${b.time} ${esc(b.name)}, ${esc(b.trainer)}`).join('\n'));
    const list = importer ? importer.info() : { n: 0 };
    out.push(`Прийшли сьогодні: ${s.visits}${core.settings.get().gymBooking ? `\nЗаписів у зал: ${gym.length}` : ''}${list.n ? `\nСписок з Instasport: ${list.n}, від ${T.ua(T.day(new Date(list.at)))}` : ''}`);
    if (s.sync.length) kb.text(`Внести в Instasport: ${s.sync.length}`, 'a:todo').row();
    kb.text('👤 Клієнт: додати або знайти', 'a:new').row();
    if (core.bridge.backend === 'instasport') kb.text('📥 Список клієнтів з Instasport', 'a:how').row();
    kb.text('↻ Оновити', 'a:desk');
    out.push('🔎 Щоб знайти клієнта, просто напиши останні 4 цифри номера або прізвище');
    return { text: out.join('\n\n'), kb };
  }
  function orderCard(id) {
    const o = core.adminState().orders.find((x) => x.id === Number(id)) || fail('Заявку вже оброблено');
    const kb = new InlineKeyboard();
    (o.status === 'paid' ? [[['✅ Віддали', `a:give:${o.id}`]]] : core.deskButtons(o)).forEach((r) => { r.forEach(([t, d]) => kb.text(t, d)); kb.row(); });
    if (o.kind === 'bar') return { text: `🥤 Замовлення №${o.id}\n${esc(o.name)}\n<b>${esc(o.title)}</b>, ${money(o.total)}${o.status === 'paid' ? ', оплачено онлайн' : ''}\n${o.table_no ? `Столик ${o.table_no}` : 'Забере на барі'}`, kb: kb.text('‹ Рецепція', 'a:desk') };
    return { text: `🟡 Заявка №${o.id}\n${esc(o.name)}, ${esc(o.phone)}\n<b>${esc(o.title)}</b>, ${o.total ? money(o.total) : 'безкоштовно'}`, kb: kb.text('‹ Рецепція', 'a:desk') };
  }
  function todo() {
    const list = core.bridge.todo(), kb = new InlineKeyboard();
    list.slice(0, MAX).forEach((x) => kb.text(`✓ Внесено №${x.id}`, `a:done:${x.id}`).row());
    return { text: list.length ? '<b>Внести в Instasport</b>\n\n' + list.slice(0, MAX).map((x) => `№${x.id}. ${esc(x.text)}`).join('\n\n') + more(list) : 'Усе внесено ✅', kb: kb.text('‹ Рецепція', 'a:desk') };
  }
  const been = (cid) => core.visitDays(cid, core.today().slice(0, 7)).includes(core.today());
  /** cid: після продажу людина зазвичай одразу йде в зал, тож прихід відмічаємо тут же. */
  function done(text, cid) {
    const n = core.bridge.todo().length, kb = new InlineKeyboard(), m = cid && core.current(cid);
    if (m && m.status === 'active' && !been(cid)) kb.text('✅ Відмітити прихід', `a:in:${cid}`).row();
    if (n) kb.text(`Внести в Instasport: ${n}`, 'a:todo').row();
    return { text, kb: kb.text('‹ Рецепція', 'a:desk') };
  }
  const how = () => ({ text: '<b>Список клієнтів з Instasport</b>\n\n1. Відкрий в Instasport список клієнтів і натисни кнопку XLS.\n2. Надішли цей файл сюди, у чат.\n\nКоли людина з цього списку увійде в бота, її ім’я та абонемент підтягнуться за номером.', kb: new InlineKeyboard().text('‹ Рецепція', 'a:desk') });

  function askCard(id) {
    const a = core.openAsk(id), kb = new InlineKeyboard();
    core.askButtons(a).forEach((r) => { r.forEach(([t, d]) => kb.text(t, d)); kb.row(); });
    return { text: esc(core.askText(a)), kb: kb.text('‹ Рецепція', 'a:desk') };
  }

  const told = (w) => (w.tg_id ? '\nКлієнту написали' : '\nКлієнт вийшов із бота, повідомлення не отримає');
  function press(data, by) {
    const [, a, x, y] = data.split(':'), id = Number(x);
    switch (a) {
      case 'desk': return home();
      case 'order': return orderCard(id);
      case 'in': { const r = core.checkin(id, String(by)); if (!r.again) note(by, 'visit', `Прихід: ${r.membership.name}`, { cid: id }); return clientCard(core.client(id), r.again ? 'Сьогодні вже відмічено\n\n' : '✅ Прихід відмічено\n\n', by); }
      case 'who': return clientCard(core.client(id), '', by);
      case 'get': {
        const r = importer && importer.waiting().find((v) => v.ext_id === x);
        if (r) importer.pull(r.phone);
        return clientCard((r && core.byPhone(r.phone)) || fail('Список змінився. Пошукай ще раз'), '', by);
      }
      case 'sell': return sell(id);
      case 'pick': return orderCard(core.deskOrder(core.client(id).id, Number(y)).id);
      case 'cash': case 'card': case 'free': {
        // хто веде касу на сайті, має побачити цю готівку у своїй зміні
        if (a === 'cash' && office && office.team.list().length && !office.till.shift()) fail('Спершу відкрий зміну на сайті рецепції');
        const o = core.order(id), c = core.client(o.client_id), r = core.markPaid(id, by, { how: a });
        if (r.again) fail('Цю заявку вже оброблено');
        note(by, o.kind === 'bar' ? 'bar' : 'sale', `${o.title}, ${a === 'cash' ? 'готівка' : a === 'card' ? 'термінал' : 'безкоштовно'}`, { cid: c.id, amount: o.total });
        if (o.kind === 'bar') { core.handOut(id); return done(`✅ Замовлення №${id}, ${a === 'cash' ? 'готівка' : 'термінал'}\n${esc(c.name)}\n<b>${esc(o.title)}</b>, ${money(o.total)}`); }
        return done(`✅ Заявка №${id}${a === 'free' ? '' : a === 'cash' ? ', готівка' : ', термінал'}\n${esc(c.name)}, ${esc(c.phone)}\n<b>${esc(o.title)}</b>\n${T.ua(r.membership.starts)} – ${T.ua(r.membership.ends)}`, c.id);
      }
      case 'give': core.handOut(id); return done(`✅ Замовлення №${id} віддали`);
      case 'no': {
        const o = core.order(id);
        if (o.status !== 'desk') fail('Цю заявку вже оброблено');
        core.cancelOrder(id);
        return done(`Заявку №${id} скасовано`);
      }
      case 'yes': core.answerRequest(id, true); return done('✅ Тренування підтверджено. Клієнту надіслано повідомлення');
      case 'busy': core.answerRequest(id, false); return done('Клієнту написали, що тренер не може');
      case 'ask': return askCard(id);
      case 'nok': case 'nno': {
        const ok = a === 'nok', w = core.openAsk(id, 'name');
        core.closeAsk(id, by, { ok });
        return done((ok ? `✅ Ім’я виправлено\n${esc(w.name)} → <b>${esc(w.text)}</b>` : `Ім’я не змінено: <b>${esc(w.name)}</b>`) + told(w));
      }
      case 'adone': { const w = core.openAsk(id, 'other'); core.closeAsk(id, by); return done(`✅ Звернення №${id} закрито${told(w)}`); }
      case 'todo': return todo();
      case 'done': core.bridge.done(id, by); return todo();
      case 'how': return how();
      default: return null;
    }
  }
  function clientCard(c, head = '', by = 0) {
    const m = core.current(c.id), was = been(c.id);
    const text = `${head}<b>${esc(c.name)}</b>\n${esc(c.phone || 'без номера')}\nУ боті: ${c.tg_id ? 'так' : 'ще ні'}\nАбонемент: ${m ? `${esc(m.name)}, до ${T.ua(m.ends)}${m.visits_left != null ? `, лишилось занять: ${m.visits_left}` : ''}` : 'немає'}${was && !head ? '\nСьогодні вже відмічено' : ''}`;
    const kb = (m && m.status === 'active' && !was ? new InlineKeyboard().text('✅ Відмітити прихід', `a:in:${c.id}`).row() : new InlineKeyboard()).text('Продати абонемент', `a:sell:${c.id}`).row();
    if (c.tg_id && c.tg_id !== by && core.role(by) === 'owner') kb.text('🔑 Доступ', `w:who:${c.id}`).row();
    return { text, kb: kb.text('‹ Рецепція', 'a:desk') };
  }
  const plain = (s) => String(s || '').toLocaleLowerCase('uk').replace(/['’ʼ`]/g, '');
  /** На рецепції шукають за останніми 4 цифрами номера; прізвище теж підходить. Дивимось і в нашу базу, і в список Instasport. */
  function lookup(raw, by) {
    const s = String(raw || '').trim(), d = s.replace(/\D/g, ''), byNumber = /^[\d\s()+-]+$/.test(s), words = plain(s).split(/\s+/).filter(Boolean);
    if (byNumber ? d.length < 4 : words.join('').length < 3) fail(byNumber ? 'Напиши останні 4 цифри номера' : 'Напиши хоча б 3 літери прізвища');
    const hit = byNumber ? (x) => String(x.phone || '').endsWith(d) : (x) => { const parts = plain(x.name).split(/\s+/); return words.every((v) => parts.some((p) => p.startsWith(v))); };
    const list = [...core.cards().map((x) => ({ ...x, go: `a:who:${x.id}` })), ...(importer ? importer.waiting().map((x) => ({ ...x, go: `a:get:${x.ext_id}` })) : [])].filter(hit).sort((a, b) => a.name.localeCompare(b.name, 'uk'));
    if (!list.length) fail(`${byNumber ? `Немає клієнта з номером на ${d}` : `Немає клієнта «${s}»`}. Щоб додати нового, натисни «Клієнт: додати або знайти»`);
    if (list.length === 1) return press(list[0].go, by);
    const kb = new InlineKeyboard();
    list.slice(0, MAX).forEach((x, i) => kb.text(`${i + 1}. ${x.name}`, x.go).row());
    return { text: `Знайшли: ${list.length}. Хто з них?\n\n${list.slice(0, MAX).map((x, i) => `${i + 1}. ${esc(x.name)}, ${esc(x.phone || 'без номера')}`).join('\n')}${list.length > MAX ? `\n\nПоказуємо перших ${MAX}. Напиши ${byNumber ? 'більше цифр' : 'ще й ім’я'}` : ''}`, kb: kb.text('‹ Рецепція', 'a:desk') };
  }
  /** «Іван Петренко 050 111 22 33» додає клієнта або виправляє ім'я, самий номер лише показує картку. */
  function addClient(raw, by = 0) {
    const card = /^\d{8}$/.test(String(raw || '').trim()) && core.find(raw).find((c) => c.code === raw.trim());
    if (card) return clientCard(core.client(card.id), '', by); // код зі сканера
    const text = String(raw || ''), digits = text.replace(/\D/g, '');
    if (!digits || (digits.length < 10 && !/\p{L}/u.test(text))) return lookup(text, by);
    const m = text.match(/\+?\d[\d\s()-]{8,}\d/) || fail('Не бачу телефону. Приклад: Іван Петренко 050 111 22 33');
    if (importer) importer.pull(m[0]);
    const name = raw.replace(m[0], ' ').replace(/[,;]/g, ' ').trim(), known = core.byPhone(m[0]);
    if (!name) return known ? clientCard(known, '', by) : fail('Такого номера в базі немає. Напиши ще й ім’я та прізвище');
    if (!known) return clientCard(core.addClient(core.fullName(name), m[0]), '✅ Додано. Коли клієнт увійде в бота з цим номером, ім’я підтягнеться саме.\n\n', by);
    const c = core.rename(known.id, core.fullName(name));
    return clientCard(c, known.name === c.name ? 'Цей клієнт уже є в базі\n\n' : `✅ Ім’я виправлено. Було: ${esc(known.name)}\n\n`, by);
  }
  function sell(cid) {
    const c = core.client(cid), kb = new InlineKeyboard();
    core.plans().filter((p) => p.people === 1).forEach((p) => kb.text(`${p.name} — ${p.price ? money(p.price) : 'безкоштовно'}`, `a:pick:${cid}:${p.id}`).row());
    return { text: `<b>${esc(c.name)}</b>\nЯкий абонемент продаємо?`, kb: kb.text('‹ Рецепція', 'a:desk') };
  }
  const summary = (s) => `У файлі клієнтів: <b>${s.total}</b>\nУже в нашій базі, оновлю: ${s.known}\nПідтягнуться, коли зареєструються: ${s.listed - s.known}\nЧинних абонементів: ${s.plans}`
    + (s.noPhone ? `\n\n⚠️ Без телефону: ${s.noPhone}. Бот їх не впізнає, доки номера немає в Instasport` : '') + (s.badPhone ? `\n⚠️ Номер з помилкою: ${s.badPhone}. Їх теж не впізнає, доки не виправлять` : '') + (s.twice ? `\n⚠️ Мають спільний номер: ${s.twice}. Бот сам запитає в них ім’я` : '')
    + (s.unknown ? `\n⚠️ Абонементів без дати: ${s.unknown}. Вони не підтягнуться` : '');
  return { home, press, addClient, lookup, summary, done };
}
module.exports = { makeDesk };

};
MODS["import"] = (require, module, exports) => {
'use strict';
const T = require('./time');
const { UserError } = require('./errors');

const fail = (m) => { throw new UserError(m); };
const key = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\d]/gu, '');
const text = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const LIVE = ['active', 'frozen', 'waiting'];

/** Таблиця «Усі клієнти» з Instasport (кнопка XLS) → рядки. Чужий файл відхиляємо одразу. */
function readClients(buf) {
  const X = require('xlsx');
  let rows;
  try { const w = X.read(buf, { type: 'buffer' }); rows = X.utils.sheet_to_json(w.Sheets[w.SheetNames[0]], { header: 1, defval: '' }); } catch { fail('Не вдалося прочитати файл. Потрібен XLS зі сторінки «Клієнти» в Instasport'); }
  const head = (rows[0] || []).map(key), at = (n) => head.indexOf(key(n));
  const col = { id: at('ID'), last: at('Прізвище'), first: at('Ім’я'), phone: at('Телефон'), code: at('Код клієнта'), plan: at('Активні абонементи'), till: at('Термін придатності'),
    birth: at('Дата народження'), since: at('Дата реєстрації у клубі'), visits: at('Усього відвідувань за весь час'), seen: at('Дата останнього відвідування'), balance: at('Рахунок'), cashback: at('Кешбек') };
  if ([col.id, col.last, col.first, col.phone].includes(-1)) fail('Це не список клієнтів. Потрібен XLS зі сторінки «Клієнти» в Instasport');
  const get = (r, k) => (col[k] < 0 ? '' : text(r[col[k]]));
  const lines = (r, k) => (col[k] < 0 ? '' : String(r[col[k]] ?? '').split('\n').map(text).join('\n').trim()); // кілька абонементів: по рядку на кожен
  return rows.slice(1).map((r) => ({ id: get(r, 'id'), name: [get(r, 'first'), get(r, 'last')].filter(Boolean).join(' '), phone: get(r, 'phone'), code: get(r, 'code'), plan: lines(r, 'plan'), till: lines(r, 'till'), ext: Object.fromEntries(['birth', 'since', 'visits', 'seen', 'balance', 'cashback'].map((k) => [k, get(r, k)]).filter(([, v]) => v)) })).filter((r) => r.id && r.name);
}

const GOODS = [[/рушник|шейкер|замок/i, 'Рушники та шейкери'], [/батончик|печиво|\bbar\b|power pro|краш/i, 'Снеки'], [/вода|морш|мориш|гип|гіп|вітамін|shot/i, 'Напої']];
/** Таблиця товарів бару з Instasport. Залишок рахуємо порціями, однакові назви складаємо. */
function readGoods(buf) {
  const X = require('xlsx');
  let rows;
  try { const w = X.read(buf, { type: 'buffer' }); rows = X.utils.sheet_to_json(w.Sheets[w.SheetNames[0]], { header: 1, defval: '' }); } catch { fail('Не вдалося прочитати файл. Потрібен XLS зі списком товарів бару'); }
  const head = (rows[0] || []).map(key), at = (n) => head.indexOf(key(n)), c = { name: at('Продукт'), unit: at('Об\'єм однієї одиниці'), left: at('Залишок на барі'), price: at('Ціна продажу'), code: at('Штрих-код') };
  if ([c.name, c.unit, c.left, c.price].includes(-1)) fail('Це не список товарів бару з Instasport');
  const num = (v) => Number(String(v).replace(/[^\d.,-]/g, '').replace(',', '.')) || 0, out = new Map();
  for (const r of rows.slice(1)) {
    const raw = text(r[c.name]).slice(0, 80), price = Math.round(num(r[c.price])), unit = num(r[c.unit]) || 1;
    if (!raw || price < 1) continue; // молоко для коктейлів окремо не продають
    const name = raw[0].toLocaleUpperCase('uk') + raw.slice(1), k = name.toLocaleLowerCase('uk'), portion = /гр/i.test(String(r[c.unit]));
    const cat = portion ? 'Протеїн, порція' : (GOODS.find(([re]) => re.test(raw)) || [, price >= 450 ? 'Банки додому' : 'Добавки, порція'])[1];
    const g = out.get(k) || { name, price, cat, stock: 0, barcode: text(r[c.code]) };
    g.stock = Math.min(9999, g.stock + Math.max(0, Math.floor(num(r[c.left]) / unit))); out.set(k, g);
  }
  return [...out.values()];
}

/**
 * Список з Instasport лежить окремо, у таблиці roster. Клієнтом бота людина стає, лише коли сама реєструється
 * (або її відкриває рецепція): тоді за номером підтягуються ім'я, код і чинний абонемент.
 */
function makeImport(db, core, normPhone) {
  const q = (s) => db.prepare(s);
  /** «МІСЯЧНИЙ АБОНЕМЕНТ | START» в Instasport це наш «START · місяць»: порівнюємо назву й кількість місяців. */
  const months = (s) => { const x = s.toLowerCase(), n = x.match(/(\d+)\s*міс/); return n ? Number(n[1]) : /рік|річн/.test(x) ? 12 : /міся/.test(x) ? 1 : 0; };
  function findPlan(name) {
    const all = q('SELECT * FROM plans').all(), k = key(name);
    return all.find((p) => key(p.name) === k) || all.find((p) => { const [brand, term] = p.name.split('·'); return term && k.includes(key(brand)) && months(term) === months(name); });
  }
  /** Рядок файлу: «Група / Назва / Підпис / Залишок», дати в сусідній колонці в тому ж порядку. */
  function memberships(r) {
    const till = r.till.split('\n');
    return r.plan.split('\n').filter(Boolean).map((line, i) => {
      const p = line.split('/').map(text), name = p[1] || p[0], ends = (till[i] || '').split('.').reverse().join('-');
      return { name, plan: findPlan(name) || null, ends: T.isDate(ends) ? ends : null, visits: p.length > 2 && /^\d+$/.test(p.at(-1)) ? Number(p.at(-1)) : null };
    });
  }
  const byExt = (id) => q('SELECT * FROM clients WHERE ext_id=?').get(id), byPhone = (p) => q('SELECT * FROM clients WHERE phone=?').get(p);
  function put(r, c) {
    const old = byExt(r.ext_id);
    if (old && old.id !== c.id) q('UPDATE clients SET ext_id=NULL WHERE id=?').run(old.id); // людина змінила номер на вже відомий
    // виправлене в нас ім'я не затираємо, доки його не змінять і в Instasport
    if (r.name !== c.ext_name) q("UPDATE clients SET name=?, name_by='desk', ext_name=? WHERE id=?").run(r.name.slice(0, 80), r.name, c.id);
    q('UPDATE clients SET ext_id=?, ext=? WHERE id=?').run(r.ext_id, r.ext, c.id);
    if (r.phone && !c.tg_id && c.phone !== r.phone) q('UPDATE clients SET phone=? WHERE id=?').run(r.phone, c.id); // номер із Telegram точніший за записаний
    if (/^\d{4,12}$/.test(r.code) && !q('SELECT 1 FROM clients WHERE code=? AND id<>?').get(r.code, c.id)) q('UPDATE clients SET code=? WHERE id=?').run(r.code, c.id);
    setMemberships(c.id, memberships(r).filter((m) => m.ends), core.today());
  }
  function run(rows, write) {
    const out = { total: rows.length, listed: 0, known: 0, noPhone: 0, badPhone: 0, twice: 0, plans: 0, unknown: 0 }, byNum = new Map(), at = new Date().toISOString();
    for (const x of rows) {
      const r = { ...x, ext_id: x.id, phone: normPhone(x.phone), ext: JSON.stringify({ ...x.ext, at: core.today() }) };
      if (!r.phone) out[x.phone ? 'badPhone' : 'noPhone'] += 1; else byNum.set(r.phone, [...(byNum.get(r.phone) || []), r]);
    }
    if (write) q('DELETE FROM roster').run();
    for (const [phone, list] of byNum) {
      if (list.length > 1) { out.twice += list.length; continue; } // спільний номер: не вгадуємо, хто це, бот запитає ім'я
      const r = list[0], c = byPhone(phone) || byExt(r.ext_id), m = memberships(r);
      out.plans += m.length; out.unknown += m.filter((x) => !x.ends).length;
      out.listed += 1; if (c) out.known += 1;
      if (!write) continue;
      q('INSERT OR IGNORE INTO roster(ext_id,phone,name,code,plan,till,ext,at) VALUES(?,?,?,?,?,?,?,?)').run(r.ext_id, phone, r.name, r.code, r.plan, r.till, r.ext, at);
      if (c) put(r, c);
    }
    return out;
  }
  /** Хтось увійшов у бота або рецепція шукає номер: якщо він є у списку, картка з'являється сама. */
  const pull = db.transaction((phoneRaw, mine) => {
    const phone = normPhone(phoneRaw), r = phone && q('SELECT * FROM roster WHERE phone=?').get(phone);
    if (!r) return;
    const have = byPhone(phone), same = byExt(r.ext_id);
    if (have ? have.ext_id : mine && mine.ext_id) return;
    if (!have && same) { q('UPDATE clients SET phone=? WHERE id=?').run(phone, same.id); return; }
    put(r, have || mine || core.addClient(r.name, phone));
  });
  /** Хто є у списку Instasport, але ще не має картки в нас. */
  const waiting = () => q('SELECT r.ext_id, r.phone, r.name FROM roster r WHERE NOT EXISTS (SELECT 1 FROM clients c WHERE c.ext_id=r.ext_id OR c.phone=r.phone)').all();
  const info = () => q('SELECT count(*) n, max(at) at FROM roster').get();
  /**
   * Абонементи з файлу й у базі зводимо докупи. Куплений через бота, який рецепція внесла в Instasport,
   * упізнаємо за назвою й датою: він лишається один, а залишок занять беремо менший.
   */
  /** Приходи, відмічені в боті, але ще не внесені в Instasport: файл про них не знає, тож віднімаємо самі. */
  const unsent = (mid) => q("SELECT data FROM sync WHERE kind='visit' AND status='todo'").all().filter((x) => JSON.parse(x.data || '{}').mid === mid).length;
  function setMemberships(cid, list, t) {
    const pool = core.memberships(cid).filter((x) => LIVE.includes(x.status) || x.status === 'used');
    const take = (f) => { const i = pool.findIndex(f); return i < 0 ? null : pool.splice(i, 1)[0]; };
    for (const m of list.filter((x) => x.ends >= t).sort((a, b) => a.ends.localeCompare(b.ends))) {
      const name = m.plan ? m.plan.name : m.name, same = (x) => (m.plan ? x.plan_id === m.plan.id : x.name === name);
      const ours = take((x) => x.source !== 'instasport' && same(x) && Math.abs(T.diffDays(x.ends, m.ends)) <= 3);
      if (ours) { if (m.visits != null && ours.visits_left != null && m.visits < ours.visits_left) q('UPDATE memberships SET visits_left=? WHERE id=?').run(m.visits, ours.id); continue; }
      const old = take((x) => x.source === 'instasport' && same(x));
      if (old) { q('UPDATE memberships SET ends=?, visits_left=? WHERE id=?').run(m.ends, m.visits == null ? null : Math.max(0, m.visits - unsent(old.id)), old.id); continue; }
      const from = m.plan ? T.addDays(m.ends, 1 - m.plan.days) : t;
      q('INSERT INTO memberships(client_id,plan_id,name,starts,ends,visits_left,freezes_left,freeze_days,source,created) VALUES(?,?,?,?,?,?,0,0,?,?)').run(cid, m.plan && m.plan.id, name, from < t ? from : t, m.ends, m.visits, 'instasport', new Date().toISOString());
    }
    pool.filter((x) => x.source === 'instasport').forEach((x) => q('UPDATE memberships SET cancelled=1 WHERE id=?').run(x.id));
  }
  /** Кого не можна впізнати за номером: телефону немає, він з помилкою або один на кількох. Порожні анкети без жодного приходу пропускаємо. */
  function odd(rows) {
    const n = new Map(), num = (x) => normPhone(x.phone); rows.forEach((x) => { const p = num(x); if (p) n.set(p, (n.get(p) || 0) + 1); });
    return rows.filter((x) => !num(x) || n.get(num(x)) > 1).map((x) => ({ ...x, why: !x.phone ? 'В Instasport не було номера. Запитай і впиши' : !num(x) ? `Номер з помилкою: ${x.phone}. Запитай правильний` : `Номер ${num(x)} записаний на кількох людей. Запитай особистий` }))
      .filter((x) => x.phone || x.plan || x.ext.seen);
  }
  /**
   * День переходу: усі люди зі свіжого файлу стають клієнтами нашої бази, а список Instasport більше не потрібен.
   * Заморозок у файлі немає, тому за бажанням власника даємо їх за умовами абонемента.
   */
  const everyone = db.transaction((rows, { freezes = false } = {}) => {
    const r = run(rows, true), was = q('SELECT count(*) n FROM clients').get().n, now = new Date().toISOString();
    for (const x of waiting()) pull(x.phone);
    for (const x of odd(rows)) {
      const c = byExt(x.id) || { id: q("INSERT INTO clients(name,ext_name,note,created) VALUES(?,?,?,?)").run(x.name.slice(0, 80), x.name, x.why, now).lastInsertRowid, name: x.name, ext_name: x.name };
      put({ ...x, ext_id: x.id, phone: null, ext: JSON.stringify({ ...x.ext, at: core.today() }) }, c);
    }
    q('SELECT id FROM clients WHERE code IS NULL').all().forEach((c) => core.giveCode(c.id));
    if (freezes) q("UPDATE memberships SET freezes_left=(SELECT freeze_count FROM plans p WHERE p.id=plan_id), freeze_days=(SELECT freeze_days FROM plans p WHERE p.id=plan_id) WHERE source='instasport' AND cancelled=0 AND plan_id IS NOT NULL AND frozen_to IS NULL AND ends>=?").run(core.today());
    q('DELETE FROM roster').run();
    return { ...r, added: q('SELECT count(*) n FROM clients').get().n - was, clients: q('SELECT count(*) n FROM clients').get().n, fix: odd(rows).length, tasks: core.bridge.goOwn() };
  });
  return { preview: (rows) => ({ ...run(rows, false), fix: odd(rows).length }), apply: db.transaction((rows) => run(rows, true)), everyone, pull, info, waiting, memberships };
}
module.exports = { readClients, readGoods, makeImport };

};
MODS["barcode"] = (require, module, exports) => {
module.exports = { barcodePng: () => "code" };
};
MODS["core"] = (require, module, exports) => {
'use strict';
const T = require('./time');
const { makeBridge, money } = require('./instasport');

const { UserError } = require('./errors');
const { makeSettings } = require('./settings');
const { makeReminders } = require('./reminders');
const fail = (m) => { throw new UserError(m); };
const normPhone = (p) => {
  let d = String(p || '').replace(/\D/g, '');
  if (d.length === 10 && d[0] === '0') d = '38' + d;
  if (d.length === 13 && d.startsWith('3800')) d = '38' + d.slice(3); // +380 050…: зайвий нуль
  if (d.startsWith('380') && d.length !== 12) return null; // український номер з помилкою
  return d.length >= 11 && d.length <= 15 ? '+' + d : null;
};

const NO_BOOKING = 'Записуватися в зал не треба: приходь, коли зручно';
const SOURCES = [['ig', 'Instagram'], ['google', 'Google або карти'], ['friend', 'Рекомендація'], ['street', 'Проходив повз'], ['other', 'Інше']];

function makeCore(db, cfg, { clock = () => new Date(), send = () => {}, sendAdmins = () => {} } = {}) {
  const bridge = makeBridge(db, { backend: cfg.backend, clock });
  const iso = () => clock().toISOString();
  const today = () => T.day(clock());
  const q = (s) => db.prepare(s);
  const HOW = { online: 'онлайн (Monobank)', cash: 'готівка', card: 'термінал', free: 'безкоштовно' };
  const settings = makeSettings(db, cfg.defaults);
  const G = () => settings.get();
  const reminders = makeReminders(db, { clock, send, settings: G });

  // ---------- клієнти ----------
  const client = (id) => q('SELECT * FROM clients WHERE id=?').get(id) || fail('Клієнта не знайдено');
  const byTg = (tg) => q('SELECT * FROM clients WHERE tg_id=?').get(tg);
  function newCode() {
    for (;;) {
      const c = String(10000000 + Math.floor(Math.random() * 89999999));
      if (!q('SELECT 1 FROM clients WHERE code=?').get(c)) return c;
    }
  }
  /** Телефон приходить лише від самого Telegram, тому за ним можна знайти вже відомого клієнта. */
  const register = db.transaction((tgId, phoneRaw, name) => {
    const phone = normPhone(phoneRaw) || fail('Не вдалося прочитати номер телефону');
    const mine = byTg(tgId), known = q('SELECT * FROM clients WHERE phone=?').get(phone);
    if (known) {
      if (mine && mine.id !== known.id) q('UPDATE clients SET tg_id=NULL WHERE id=?').run(mine.id);
      if (known.tg_id !== tgId) q('UPDATE clients SET staff=NULL WHERE id=?').run(known.id); // інший акаунт з тим самим номером доступу не успадковує
      q('UPDATE clients SET tg_id=?, code=coalesce(code,?) WHERE id=?').run(tgId, newCode(), known.id);
      return client(known.id);
    }
    if (mine) { q('UPDATE clients SET phone=? WHERE id=?').run(phone, mine.id); return client(mine.id); }
    // Telegram дає лише ім'я з профілю, часто нікнейм, тому name_by порожнє: бот запитає повне ім'я
    const r = q('INSERT INTO clients(tg_id,phone,name,code,created,name_by) VALUES(?,?,?,?,?,NULL)').run(tgId, phone, String(name || 'Клієнт').slice(0, 80), newCode(), iso());
    return client(r.lastInsertRowid);
  });

  const giveCode = (id) => q('UPDATE clients SET code=? WHERE id=? AND code IS NULL').run(newCode(), id);
  const byPhone = (p) => q('SELECT * FROM clients WHERE phone=?').get(normPhone(p));
  /** Клієнт без Telegram: рецепція записує його сама, а бот упізнає за телефоном пізніше. */
  function addClient(name, phoneRaw) {
    const phone = normPhone(phoneRaw) || fail('Перевір номер телефону');
    const known = byPhone(phone);
    if (known) fail(`Цей номер уже є: ${known.name}`);
    return client(q('INSERT INTO clients(phone,name,code,created) VALUES(?,?,?,?)').run(phone, name, newCode(), iso()).lastInsertRowid);
  }
  const setSource = (cid, key) => { if (!SOURCES.some((s) => s[0] === key)) fail('Обери варіант зі списку'); q('UPDATE clients SET source=? WHERE id=?').run(key, cid); };
  /** Справжні ім'я та прізвище: щонайменше два слова, лише літери. */
  function fullName(raw) {
    const words = String(raw || '').replace(/[`´']/g, '’').replace(/\s+/g, ' ').trim().split(' ');
    if (words.length < 2 || words.length > 4 || words.join(' ').length > 80 || words.some((x) => !/^\p{L}[\p{L}\p{M}’ʼ-]+$/u.test(x))) fail('Напиши справжні ім’я та прізвище, без нікнейма. Приклад: Іван Петренко');
    return words.map((x) => x[0].toLocaleUpperCase('uk') + x.slice(1)).join(' ');
  }
  /** Клієнт вписує ім'я сам, лише якщо клуб його ще не знає. */
  function setName(cid, raw) {
    const c = client(cid), name = fullName(raw);
    if (c.name_by) fail('Ім’я вже записане');
    q("UPDATE clients SET name=?, name_by='self' WHERE id=?").run(name, cid);
    sendAdmins(`🆕 Новий клієнт у боті, за номером у базі не знайшовся\n${name}\n${c.phone}`);
    return client(cid);
  }
  function rename(cid, raw) {
    const name = String(raw || '').replace(/\s+/g, ' ').trim();
    if (name.length < 2 || name.length > 80) fail('Ім’я має бути від 2 до 80 символів');
    const c = client(cid);
    q("UPDATE clients SET name=?, name_by='desk' WHERE id=?").run(name, cid);
    if (c.ext_id && c.name !== name) bridge.push('name', { old: c.name, client: name, phone: c.phone });
    return client(cid);
  }

  // ---------- клієнт просить щось виправити ----------
  const askButtons = (a) => (a.kind === 'name' ? [[['Виправити', `a:nok:${a.id}`], ['Не міняти', `a:nno:${a.id}`]]] : [[['Відповісти', `a:reply:${a.id}`], ['Вирішено', `a:adone:${a.id}`]]]);
  const askText = (a) => (a.kind === 'name' ? `✏️ Просить виправити ім’я, №${a.id}\n${a.phone}\nЗараз: ${a.name}\nМає бути: ${a.text}` : `❗️ Помилка в даних, №${a.id}\n${a.name}, ${a.phone}\n${a.text}`);
  const asks = (cid) => q(`SELECT a.*, c.name, c.phone, c.tg_id FROM asks a JOIN clients c ON c.id=a.client_id WHERE a.status='open' ${cid ? 'AND a.client_id=?' : ''} ORDER BY a.id`).all(...(cid ? [cid] : []));
  const openAsk = (id, kind) => asks().find((a) => a.id === id && (!kind || a.kind === kind)) || fail('Це звернення вже оброблено');
  const ask = db.transaction((cid, kind, raw) => {
    const c = client(cid), text = kind === 'name' ? fullName(raw) : String(raw || '').trim();
    if (kind === 'name' && text === c.name) fail('Саме так ім’я вже й записане');
    if (kind !== 'name' && (text.length < 5 || text.length > 500)) fail('Опиши помилку: від 5 до 500 символів');
    if (kind === 'name') q("UPDATE asks SET status='old' WHERE client_id=? AND kind='name' AND status='open'").run(cid); // діє лише останнє прохання
    else if (asks(cid).filter((a) => a.kind !== 'name').length >= 3) fail('Рецепція ще розглядає твої попередні звернення');
    const a = openAsk(Number(q('INSERT INTO asks(client_id,kind,text,created) VALUES(?,?,?,?)').run(cid, kind, text, iso()).lastInsertRowid));
    sendAdmins(askText(a), askButtons(a));
    return a;
  });
  const closeAsk = db.transaction((id, by, { ok = true, reply = '' } = {}) => {
    const a = openAsk(id), name = a.kind === 'name', text = String(reply).trim();
    if (text.length > 1000) fail('Відповідь задовга: до 1000 символів');
    q('UPDATE asks SET status=?, done_at=?, done_by=? WHERE id=?').run(ok ? 'done' : 'no', iso(), String(by), id);
    if (name && ok) rename(a.client_id, a.text);
    const say = name ? (ok ? `✅ Ім’я виправлено: ${a.text}` : `Рецепція не змінила ім’я. Якщо там справді помилка, подзвони: ${G().phone}`) : text ? `💬 Відповідь рецепції на твоє звернення\n\n${text}` : '✅ Рецепція перевірила твоє звернення';
    if (a.tg_id) send(a.tg_id, say);
    return a;
  });
  /** Вихід із бота: картка й абонементи лишаються, за номером телефону клієнт повернеться до них. */
  const unlink = (cid) => q('UPDATE clients SET tg_id=NULL, staff=NULL WHERE id=?').run(cid);
  // ---------- доступи ----------
  /** 'owner', 'desk' або ''. Перший власник записаний у .env, решті доступ дає власник у чаті. */
  const role = (tg) => ((cfg.owners || []).includes(tg) ? 'owner' : (cfg.admins || []).includes(tg) ? 'desk' : (tg && (byTg(tg) || {}).staff) || '');
  const staffIds = (only) => [...new Set([...(cfg.owners || []), ...(only ? [] : cfg.admins || []), ...q("SELECT tg_id FROM clients WHERE tg_id IS NOT NULL AND staff IN ('owner',?)").all(only ? 'owner' : 'desk').map((r) => r.tg_id)])];
  const setRole = (by, cid, to) => {
    const c = client(cid);
    if (role(by) !== 'owner') fail('Доступ дає лише власник');
    if (!c.tg_id) fail('Людина ще не зайшла в бота');
    if (c.tg_id === by || [...(cfg.owners || []), ...(cfg.admins || [])].includes(c.tg_id)) fail('Цей доступ тут змінити не можна');
    q('UPDATE clients SET staff=? WHERE id=?').run(to === 'owner' || to === 'desk' ? to : null, cid);
    return client(cid);
  };
  const accept = (cid) => { q('UPDATE clients SET accepted=? WHERE id=? AND accepted IS NULL').run(iso(), cid); return true; };

  // ---------- абонементи ----------
  function view(m, t = today()) {
    const frozen = !!m.frozen_from && m.frozen_from <= t && t <= m.frozen_to;
    const status = m.cancelled ? 'cancelled' : m.ends < t ? 'ended' : m.visits_left === 0 ? 'used' : m.starts > t ? 'waiting' : frozen ? 'frozen' : 'active';
    return { ...m, status, daysLeft: status === 'ended' ? 0 : T.diffDays(t > m.starts ? t : m.starts, m.ends) + 1, total: T.diffDays(m.starts, m.ends) + 1 };
  }
  const memberships = (cid) => q('SELECT * FROM memberships WHERE client_id=? AND cancelled=0 ORDER BY ends DESC, id DESC').all(cid).map((m) => view(m));
  const current = (cid) => {
    const all = memberships(cid);
    return all.filter((m) => m.status === 'active').sort((a, b) => a.ends.localeCompare(b.ends))[0] || all.find((m) => m.status === 'frozen') || null;
  };
  const plan = (id) => q('SELECT * FROM plans WHERE id=? AND active=1').get(id) || fail('Такого абонемента немає');

  /** Новий абонемент стає в чергу після чинного, щоб оплачені дні не згоріли. */
  function startOf(cid, p) {
    const last = memberships(cid).filter((m) => ['active', 'frozen', 'waiting'].includes(m.status)).sort((a, b) => b.ends.localeCompare(a.ends))[0];
    return last && p.days > 1 ? T.addDays(last.ends, 1) : today();
  }
  function grant(cid, p, orderId, source, from) {
    const first = startOf(cid, p), starts = from && from > first ? from : first;
    const r = q('INSERT INTO memberships(client_id,plan_id,name,starts,ends,visits_left,freezes_left,freeze_days,order_id,source,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run(cid, p.id, p.name, starts, T.addDays(starts, p.days - 1), p.visits, p.freeze_count, p.freeze_days, orderId, source, iso());
    return q('SELECT * FROM memberships WHERE id=?').get(r.lastInsertRowid);
  }
  const ownMembership = (cid, id) => {
    const m = q('SELECT * FROM memberships WHERE id=? AND client_id=? AND cancelled=0').get(id, cid);
    return m ? view(m) : fail('Абонемент не знайдено');
  };
  const freeze = db.transaction((cid, id, days) => {
    const m = ownMembership(cid, id), c = client(cid), t = today();
    if (m.status !== 'active') fail('Заморозити можна лише чинний абонемент');
    if (!m.freezes_left) fail('Заморозок більше не лишилось');
    if (!Number.isInteger(days) || days < 1 || days > m.freeze_days) fail(`Можна заморозити на 1–${m.freeze_days} днів`);
    const to = T.addDays(t, days - 1), ends = T.addDays(m.ends, days);
    if (q("SELECT 1 FROM bookings WHERE client_id=? AND status='booked' AND kind='gym' AND date BETWEEN ? AND ?").get(cid, t, to)) fail('На ці дні є запис. Спершу скасуй його');
    q('UPDATE memberships SET frozen_from=?, frozen_to=?, ends=?, freezes_left=freezes_left-1 WHERE id=?').run(t, to, ends, id);
    shiftNext(cid, m.ends, days);
    bridge.push('freeze', { plan: m.name, client: c.name, phone: c.phone, from: t, to });
    return ownMembership(cid, id);
  });
  const unfreeze = db.transaction((cid, id) => {
    const m = ownMembership(cid, id), c = client(cid), t = today();
    if (m.status !== 'frozen') fail('Абонемент не заморожений');
    const unused = T.diffDays(t, m.frozen_to) + 1; // сьогодні вже можна тренуватись
    const ends = T.addDays(m.ends, -unused);
    if (t === m.frozen_from) q('UPDATE memberships SET frozen_from=NULL, frozen_to=NULL, ends=?, freezes_left=freezes_left+1 WHERE id=?').run(ends, id);
    else q('UPDATE memberships SET frozen_to=?, ends=? WHERE id=?').run(T.addDays(t, -1), ends, id);
    shiftNext(cid, m.ends, -unused);
    bridge.push('unfreeze', { plan: m.name, client: c.name, phone: c.phone, ends });
    return ownMembership(cid, id);
  });
  /** Куплений наперед абонемент зсувається разом із заморозкою попереднього. */
  function shiftNext(cid, afterEnds, days) {
    for (const n of q('SELECT * FROM memberships WHERE client_id=? AND cancelled=0 AND starts>?').all(cid, afterEnds)) {
      q('UPDATE memberships SET starts=?, ends=? WHERE id=?').run(T.addDays(n.starts, days), T.addDays(n.ends, days), n.id);
    }
  }

  function pullNext(cid, afterEnds) {
    const next = q('SELECT min(starts) s FROM memberships WHERE client_id=? AND cancelled=0 AND starts>?').get(cid, afterEnds).s;
    if (next) shiftNext(cid, afterEnds, -T.diffDays(T.addDays(today(), 1), next));
  }

  // ---------- замовлення ----------
  const order = (id) => { const o = q('SELECT * FROM orders WHERE id=?').get(id); return o ? { ...o, items: o.items ? JSON.parse(o.items) : null } : fail('Замовлення не знайдено'); };
  const addOrder = (o) => order(q('INSERT INTO orders(client_id,kind,plan_id,items,table_no,title,total,pay,status,created) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(o.cid, o.kind, o.planId || null, o.items ? JSON.stringify(o.items) : null, o.table || null, o.title, o.total, o.pay, o.pay === 'online' ? 'await' : 'desk', iso()).lastInsertRowid);
  const okPay = (p) => (p === 'online' || p === 'desk' ? p : fail('Обери спосіб оплати'));

  /** Продаж на рецепції: бере заявку клієнта, якщо вона вже є, інакше створює нову. */
  function deskOrder(cid, planId) {
    const p = plan(planId), wait = q("SELECT id FROM orders WHERE client_id=? AND plan_id=? AND status='desk'").get(cid, planId);
    if (wait) return order(wait.id);
    checkTrial(cid, p);
    return addOrder({ cid, kind: 'plan', planId, title: p.name, total: p.price, pay: 'desk' });
  }
  function checkTrial(cid, p) {
    if (p.trial && (memberships(cid).length || q("SELECT 1 FROM orders o JOIN plans p ON p.id=o.plan_id WHERE o.client_id=? AND p.trial=1 AND o.status NOT IN ('cancelled','refunded')").get(cid))) fail('Пробне відвідування доступне лише один раз, новим клієнтам');
  }
  /** Кнопки під заявкою в чаті рецепції. Сімейний абонемент потребує даних усіх учасників, тому його тут не закрити. */
  const deskButtons = (o) => [...(o.people > 1 ? [] : [o.total ? [['Готівка', `a:cash:${o.id}`], ['Термінал', `a:card:${o.id}`]] : [['Підтвердити', `a:free:${o.id}`]]]), [['Скасувати заявку', `a:no:${o.id}`]]];
  function orderPlan(cid, planId, pay) {
    const p = plan(planId), c = client(cid); okPay(pay);
    if ((p.desk_only || !p.price) && pay === 'online') fail('Цей абонемент оформлюють на рецепції');
    checkTrial(cid, p);
    const dup = q("SELECT id FROM orders WHERE client_id=? AND plan_id=? AND status='desk'").get(cid, planId);
    if (dup && pay === 'desk') fail('Така заявка вже є. Рецепція її бачить');
    const o = addOrder({ cid, kind: 'plan', planId, title: p.name, total: p.price, pay });
    if (pay === 'desk') sendAdmins(`🟡 Заявка №${o.id}\n${c.name}, ${c.phone}\n${p.name}, ${money(p.price)}\nОплата на рецепції`, deskButtons({ id: o.id, total: p.price, people: p.people }));
    return o;
  }
  function cartLines(items) {
    if (!Array.isArray(items) || !items.length || items.length > 30) fail('Кошик порожній');
    const lines = [];
    for (const i of items) {
      const p = q('SELECT * FROM products WHERE id=? AND active=1').get(i.id) || fail('Товар не знайдено');
      if (!Number.isInteger(i.qty) || i.qty < 1 || i.qty > 99) fail('Неправильна кількість');
      if (lines.some((l) => l.id === p.id)) fail('Товар повторюється в кошику');
      if (p.stock < i.qty) fail(p.stock ? `«${p.name}»: лишилось ${p.stock}` : `«${p.name}» закінчився`);
      lines.push({ id: p.id, name: p.name, price: p.price, qty: i.qty, cost: p.cost });
    }
    return lines;
  }
  const orderBar = db.transaction((cid, items, pay, table = null) => {
    okPay(pay);
    if (table != null && !(Number.isInteger(table) && table >= 1 && table <= G().tables)) fail('Такого столика немає');
    const where = table ? `Столик ${table}` : 'Забере на барі';
    const c = client(cid), lines = cartLines(items);
    lines.forEach((l) => q('UPDATE products SET stock=stock-? WHERE id=?').run(l.qty, l.id)); // тримаємо товар за клієнтом
    const o = addOrder({ cid, kind: 'bar', items: lines, table, title: lines.map((l) => `${l.name} ×${l.qty}`).join(', '), total: lines.reduce((s, l) => s + l.price * l.qty, 0), pay });
    if (pay === 'desk') sendAdmins(`🥤 Бар, замовлення №${o.id}\n${c.name}\n${o.title}\n${money(o.total)}, оплата на барі\n${where}`, deskButtons({ id: o.id, total: o.total, people: 1 }));
    return o;
  });
  const setInvoice = (id, invoiceId) => q('UPDATE orders SET invoice_id=? WHERE id=?').run(invoiceId, id);
  const byInvoice = (inv) => { const r = q('SELECT id FROM orders WHERE invoice_id=?').get(inv); return r ? order(r.id) : null; };

  /** Повторний виклик безпечний: банк може надіслати те саме сповіщення кілька разів. */
  const markPaid = db.transaction((id, by, { how, members = [], starts } = {}) => {
    const o = order(id), c = client(o.client_id);
    if (o.paid_at) return { order: o, again: true };
    if (o.status === 'cancelled') { // гроші прийшли після скасування: замовлення оживає
      if (by !== 'mono') fail('Замовлення вже скасоване');
      if (o.kind === 'bar') o.items.forEach((l) => q('UPDATE products SET stock=stock-? WHERE id=?').run(l.qty, l.id));
    }
    const mono = by === 'mono';
    if (!mono && o.status !== 'desk') fail('Це замовлення клієнт оплачує онлайн');
    if (!mono && o.total && how !== 'cash' && how !== 'card') fail('Обери, як оплатили: готівка чи термінал');
    const method = mono ? 'online' : o.total ? how : 'free';
    q('UPDATE orders SET status=?, paid_at=?, paid_by=?, paid_how=? WHERE id=?').run(o.kind === 'plan' ? 'done' : 'paid', iso(), String(by), method, id);
    let m = null;
    if (o.kind === 'plan') {
      const p = q('SELECT * FROM plans WHERE id=?').get(o.plan_id);
      const people = mono ? [c.id] : [...new Set([c.id, ...members])];
      if (!mono && people.length !== p.people) fail(`Абонемент на ${p.people} людей: вкажи всіх учасників`);
      for (const pid of people) {
        const one = client(pid), g = grant(pid, p, o.id, mono ? 'online' : 'desk', starts);
        m = m || g;
        if (one.tg_id) send(one.tg_id, `✅ ${p.name}\nДіє з ${T.ua(g.starts)} до ${T.ua(g.ends)}`);
      }
      const rest = people.slice(1).map((x) => client(x)).map((x) => `${x.name}, ${x.phone}`).join('; ');
      bridge.push('sale', { plan: p.name, client: c.name, phone: c.phone + (rest ? ` + ${rest}` : ''), how: HOW[method], total: o.total, starts: m.starts, ends: m.ends });
      if (by === 'mono') sendAdmins(`🟢 Оплачено онлайн, №${o.id}\n${c.name}, ${c.phone}\n${p.name}, ${money(o.total)}`);
    } else {
      bridge.push('bar', { title: o.title, client: c.name, how: HOW[method], total: o.total });
      if (by === 'mono') sendAdmins(`🥤 Бар, оплачено онлайн, №${o.id}\n${c.name}\n${o.title}\n${money(o.total)}\n${o.table_no ? `Столик ${o.table_no}` : 'Забере на барі'}`, [[['✅ Віддали', `a:give:${o.id}`]]]);
    }
    return { order: order(id), membership: m && view(m) };
  });
  const cancelOrder = db.transaction((id, { cid } = {}) => {
    const o = order(id);
    if (cid && o.client_id !== cid) fail('Замовлення не знайдено');
    if (o.paid_at) fail('Оплачене замовлення скасовує рецепція з поверненням грошей');
    if (o.status === 'cancelled') return o;
    if (o.kind === 'bar') o.items.forEach((l) => q('UPDATE products SET stock=stock+? WHERE id=?').run(l.qty, l.id));
    q("UPDATE orders SET status='cancelled' WHERE id=?").run(id);
    const c = client(o.client_id);
    if (!cid && o.status === 'desk' && c.tg_id) send(c.tg_id, `Заявку «${o.title}» скасовано на рецепції`);
    return order(id);
  });
  /** Повернення: абонемент зникає, гроші власник повертає сам (Monobank, термінал або каса). */
  const refund = db.transaction((id, { by = null, restock = false } = {}) => {
    const o = order(id), c = o.client_id ? client(o.client_id) : { name: 'без картки', phone: '' }, t = today();
    if (!o.paid_at || o.status === 'refunded') fail('Це замовлення не оплачене або вже повернене');
    for (const m of q('SELECT * FROM memberships WHERE order_id=? AND cancelled=0').all(id)) {
      q('UPDATE memberships SET cancelled=1 WHERE id=?').run(m.id);
      const next = q('SELECT 1 FROM memberships WHERE client_id=? AND cancelled=0 AND starts=?').get(m.client_id, T.addDays(m.ends, 1));
      if (next && m.ends >= t) shiftNext(m.client_id, m.ends, -T.diffDays(m.starts > t ? m.starts : t, T.addDays(m.ends, 1)));
    }
    if (o.kind === 'bar' && (o.status === 'paid' || restock)) o.items.forEach((l) => q('UPDATE products SET stock=stock+? WHERE id=?').run(l.qty, l.id));
    q("UPDATE orders SET status='refunded', refunded_at=?, refunded_by=? WHERE id=?").run(iso(), by && String(by), id);
    bridge.push('refund', { title: o.title, total: o.total, how: HOW[o.paid_how], client: c.name, phone: c.phone });
    if (c.tg_id) send(c.tg_id, `Повернення за «${o.title}»: ${money(o.total)}`);
    return order(id);
  });
  const handOut = (id) => {
    if (!q("UPDATE orders SET status='done' WHERE id=? AND kind='bar' AND status='paid'").run(id).changes) fail('Спершу відміть оплату');
    return order(id);
  };

  // ---------- запис ----------
  function checkDate(date) {
    if (!T.isDate(date)) fail('Неправильна дата');
    if (date < today() || date > T.addDays(today(), G().daysAhead)) fail(`Записатись можна на ${G().daysAhead} днів наперед`);
  }
  const range = (a, b, step) => { const o = []; for (let m = T.toMin(a); m + step <= T.toMin(b); m += step) o.push(T.toHM(m)); return o; };
  function slots(kind, date, trainerId) {
    checkDate(date);
    const now = T.stamp(clock());
    if (kind === 'gym' && !G().gymBooking) return [];
    if (kind === 'gym') {
      const busy = Object.fromEntries(q("SELECT time, count(*) n FROM bookings WHERE kind='gym' AND date=? AND status='booked' GROUP BY time").all(date).map((r) => [r.time, r.n]));
      const wd = new Date(date + 'T00:00:00Z').getUTCDay();
      return range(...(wd % 6 ? G().weekday : G().weekend).split('-'), G().step).filter((t) => `${date}T${t}` > now).map((t) => ({ time: t, free: G().capacity - (busy[t] || 0) }));
    }
    const tr = q('SELECT * FROM trainers WHERE id=? AND active=1').get(trainerId) || fail('Тренера не знайдено');
    if (!tr.days.includes(String(new Date(date + 'T00:00:00Z').getUTCDay() || 7))) return [];
    const taken = new Set(q("SELECT time FROM bookings WHERE trainer_id=? AND date=? AND status IN ('booked','request')").all(tr.id, date).map((r) => r.time));
    return range(...tr.hours.split('-'), 60).filter((t) => `${date}T${t}` > now).map((t) => ({ time: t, free: taken.has(t) ? 0 : 1 }));
  }
  /** Чи пустить абонемент у зал цього дня, з урахуванням уже зроблених записів. */
  function covers(cid, date) {
    return memberships(cid).find((m) => {
      if (m.starts > date || m.ends < date || m.visits_left === 0) return false;
      if (m.frozen_from && m.frozen_from <= date && date <= m.frozen_to) return false;
      if (m.visits_left == null) return true;
      const planned = q("SELECT count(*) n FROM bookings WHERE client_id=? AND kind='gym' AND status='booked' AND date BETWEEN ? AND ?").get(cid, today(), m.ends).n;
      return planned < m.visits_left;
    });
  }
  /** Чому клієнт не може записатися в зал цього дня; null, якщо може. */
  function gymBlock(cid, date) {
    if (q("SELECT 1 FROM bookings WHERE client_id=? AND date=? AND kind='gym' AND status='booked'").get(cid, date)) return 'На цей день у тебе вже є запис у зал';
    return covers(cid, date) ? null : 'На цей день немає чинного абонемента';
  }
  const book = db.transaction((cid, { kind, date, time, trainerId }) => {
    const c = client(cid);
    if (kind !== 'gym' && kind !== 'personal') fail('Невідомий тип запису');
    if (kind === 'gym' && !G().gymBooking) fail(NO_BOOKING);
    const s = slots(kind, date, trainerId).find((x) => x.time === time) || fail('Цей час уже недоступний');
    if (q("SELECT 1 FROM bookings WHERE client_id=? AND date=? AND time=? AND status IN ('booked','request')").get(cid, date, time)) fail('На цей час у тебе вже є запис');
    if (s.free < 1) fail('Місць на цей час немає');
    if (kind === 'gym') { const no = gymBlock(cid, date); if (no) fail(no); }
    const st = kind === 'gym' ? 'booked' : 'request';
    const id = q('INSERT INTO bookings(client_id,kind,trainer_id,date,time,status,created) VALUES(?,?,?,?,?,?,?)').run(cid, kind, kind === 'personal' ? trainerId : null, date, time, st, iso()).lastInsertRowid;
    if (kind === 'personal') sendAdmins(`💪 Персональне, заявка №${id}\n${c.name}, ${c.phone}\n${q('SELECT name FROM trainers WHERE id=?').get(trainerId).name}, ${T.ua(date)} о ${time}`, [[['Підтвердити', `a:yes:${id}`], ['Не може', `a:busy:${id}`]]]);
    return { id, status: st };
  });
  const canCancel = (b) => T.stamp(new Date(clock().getTime() + G().cancelHours * 36e5)) <= `${b.date}T${b.time}`;
  const cancelBooking = db.transaction((cid, id) => {
    const b = q("SELECT * FROM bookings WHERE id=? AND client_id=? AND status IN ('booked','request')").get(id, cid) || fail('Запис не знайдено');
    if (b.status === 'booked' && !canCancel(b)) fail(`Скасувати можна не пізніше ніж за ${G().cancelHours} год. Подзвони на рецепцію`);
    q("UPDATE bookings SET status='cancelled' WHERE id=?").run(id);
    return true;
  });
  const bookings = (cid) => q(`SELECT b.*, t.name trainer FROM bookings b LEFT JOIN trainers t ON t.id=b.trainer_id
    WHERE client_id=? AND status IN ('booked','request') AND date>=? ORDER BY date,time`).all(cid, today()).map((b) => ({ ...b, canCancel: b.status === 'request' || canCancel(b) }));
  const answerRequest = db.transaction((id, ok) => {
    const b = q("SELECT b.*, t.name trainer FROM bookings b JOIN trainers t ON t.id=b.trainer_id WHERE b.id=? AND b.status='request'").get(id) || fail('Заявку вже оброблено');
    q('UPDATE bookings SET status=? WHERE id=?').run(ok ? 'booked' : 'cancelled', id);
    const c = client(b.client_id), when = `${T.ua(b.date)} о ${b.time}`;
    if (c.tg_id) send(c.tg_id, ok ? `✅ Тренування підтверджено\n${b.trainer}, ${when}` : `Тренер не може ${when}. Обери, будь ласка, інший час`);
    return true;
  });

  // ---------- вхід у зал ----------
  const checkin = db.transaction((cid, by = null) => {
    const c = client(cid), t = today(), time = T.stamp(clock()).slice(11);
    const seen = q('SELECT * FROM visits WHERE client_id=? AND date=?').get(cid, t);
    if (seen) return { again: true, visit: seen.id, client: c.name, membership: ownMembership(cid, seen.membership_id) };
    const m = current(cid);
    if (!m) fail(`${c.name}: немає чинного абонемента`);
    if (m.status === 'frozen') fail(`${c.name}: абонемент заморожений до ${T.ua(m.frozen_to)}`);
    if (m.visits_left != null) {
      q('UPDATE memberships SET visits_left=visits_left-1 WHERE id=?').run(m.id);
      if (m.visits_left === 1) pullNext(cid, m.ends); // заняття скінчились раніше за термін: наступний абонемент починається завтра
    }
    const visit = Number(q('INSERT INTO visits(client_id,membership_id,date,at,by_who) VALUES(?,?,?,?,?)').run(cid, m.id, t, iso(), by && String(by)).lastInsertRowid);
    q("UPDATE bookings SET status='visited' WHERE client_id=? AND date=? AND kind='gym' AND status='booked'").run(cid, t);
    bridge.push('visit', { mid: m.id, client: c.name, phone: c.phone, date: t, time });
    const after = ownMembership(cid, m.id);
    reminders.visited(c, after);
    return { again: false, visit, client: c.name, membership: after };
  });
  /** Відмітили не ту людину: повертаємо заняття й забираємо сьогоднішній прихід. */
  const undoVisit = db.transaction((id) => {
    const v = q('SELECT * FROM visits WHERE id=? AND date=?').get(id, today()) || fail('Скасувати можна лише сьогоднішній прихід');
    const c = client(v.client_id), m = q('SELECT * FROM memberships WHERE id=?').get(v.membership_id);
    if (m.visits_left === 0 && q('SELECT 1 FROM memberships WHERE client_id=? AND cancelled=0 AND starts=?').get(c.id, T.addDays(today(), 1))) fail('Наступний абонемент уже перенесено на завтра. Виправ дати вручну');
    if (m.visits_left != null) q('UPDATE memberships SET visits_left=visits_left+1 WHERE id=?').run(m.id);
    q('DELETE FROM visits WHERE id=?').run(id);
    const task = bridge.backend === 'instasport' && q("SELECT id,data,status FROM sync WHERE kind='visit' ORDER BY id DESC").all().find((x) => { const d = JSON.parse(x.data || '{}'); return d.mid === m.id && d.date === v.date; });
    if (task && task.status === 'todo') q('DELETE FROM sync WHERE id=?').run(task.id); else if (task) bridge.push('unvisit', { client: c.name, phone: c.phone, date: v.date });
    return c.id;
  });
  /** Власник править абонемент руками: подарував дні, виправив залишок. */
  const adjust = db.transaction((cid, id, { ends, visits, why }) => {
    const m = ownMembership(cid, id), c = client(cid), reason = String(why || '').trim();
    if (!T.isDate(ends) || ends < m.starts || ends > T.addDays(today(), 1200)) fail('Перевір дату закінчення');
    if (m.visits_left != null && !(Number.isInteger(visits) && visits >= 0 && visits <= 500)) fail('Занять: потрібне число від 0 до 500');
    if (reason.length < 3 || reason.length > 200) fail('Напиши причину');
    q('UPDATE memberships SET ends=?, visits_left=? WHERE id=?').run(ends, m.visits_left == null ? null : visits, id);
    if (ends !== m.ends) shiftNext(cid, m.ends > ends ? ends : m.ends, T.diffDays(m.ends, ends));
    bridge.push('adjust', { plan: m.name, client: c.name, phone: c.phone, ends, visits: m.visits_left == null ? null : visits, why: reason });
    return ownMembership(cid, id);
  });
  const editClient = db.transaction((cid, b) => {
    const c = client(cid), phone = b.phone === undefined ? c.phone : normPhone(b.phone) || fail('Перевір номер телефону');
    const birth = String(b.birth || '').trim(), note = String(b.note || '').trim();
    if (birth && (!T.isDate(birth) || birth < '1920-01-01' || birth > today())) fail('Перевір дату народження');
    if (note.length > 500) fail('Нотатка: до 500 символів');
    if (phone !== c.phone) {
      if (c.tg_id) fail('Цей номер клієнт підтвердив у Telegram. Новий номер він має надіслати боту сам');
      const other = byPhone(phone);
      if (other) {
        // людина зайшла в бота сама, а старий номер у картці був з помилкою: порожню нову картку зливаємо зі старою
        const busy = ['memberships', 'orders', 'visits', 'bookings'].some((t) => q(`SELECT 1 FROM ${t} WHERE client_id=?`).get(other.id));
        if (busy) fail(`Цей номер уже є: ${other.name}`);
        q('UPDATE asks SET client_id=? WHERE client_id=?').run(cid, other.id);
        q('UPDATE journal SET client_id=? WHERE client_id=?').run(cid, other.id);
        q('DELETE FROM clients WHERE id=?').run(other.id);
        q('UPDATE clients SET tg_id=?, accepted=?, notify=?, source=coalesce(source,?) WHERE id=?').run(other.tg_id, other.accepted, other.notify, other.source, cid);
      }
      q('UPDATE clients SET phone=? WHERE id=?').run(phone, cid);
    }
    if (b.name !== undefined && b.name !== c.name) rename(cid, b.name);
    q('UPDATE clients SET birth=?, note=? WHERE id=?').run(birth || null, note || null, cid);
    return client(cid);
  });

  // ---------- рецепція ----------
  const cards = () => q('SELECT id, phone, name FROM clients').all();
  function find(text) {
    const s = String(text || '').trim();
    if (s.length < 2) return [];
    const digits = s.replace(/\D/g, ''), low = s.toLocaleLowerCase('uk');
    return q('SELECT * FROM clients').all() // LOWER у SQLite не розуміє кирилицю
      .filter((c) => c.code === s || low.split(/\s+/).every((x) => c.name.toLocaleLowerCase('uk').includes(x)) || (digits.length >= 4 && (c.phone || '').includes(digits)))
      .slice(0, 20).map((c) => ({ id: c.id, name: c.name, phone: c.phone, code: c.code, membership: current(c.id) }));
  }
  const adminState = () => ({
    orders: q(`SELECT o.id,o.kind,o.title,o.total,o.status,o.table_no,o.plan_id,o.client_id,coalesce(p.people,1) people,c.name,c.phone FROM orders o LEFT JOIN plans p ON p.id=o.plan_id JOIN clients c ON c.id=o.client_id
      WHERE o.status IN ('desk','paid') ORDER BY o.id`).all(),
    requests: q(`SELECT b.id,b.date,b.time,c.name,c.phone,t.name trainer FROM bookings b JOIN clients c ON c.id=b.client_id JOIN trainers t ON t.id=b.trainer_id
      WHERE b.status='request' ORDER BY b.date,b.time`).all(),
    today: q(`SELECT b.time,b.kind,c.name,t.name trainer FROM bookings b JOIN clients c ON c.id=b.client_id LEFT JOIN trainers t ON t.id=b.trainer_id
      WHERE b.date=? AND b.status='booked' ORDER BY b.time`).all(today()),
    visits: q('SELECT count(*) n FROM visits WHERE date=?').get(today()).n,
    subscribers: q('SELECT count(*) n FROM clients WHERE tg_id IS NOT NULL AND notify=1').get().n,
    sync: bridge.todo(), backend: bridge.backend,
  });
  const audience = () => q('SELECT tg_id FROM clients WHERE tg_id IS NOT NULL AND notify=1').all().map((r) => r.tg_id);

  // ---------- за розкладом ----------
  function tick() {
    const old = new Date(clock().getTime() - 40 * 6e4).toISOString();
    q("SELECT id FROM orders WHERE status='await' AND invoice_id IS NULL AND created<?").all(old).forEach((o) => cancelOrder(o.id));
    reminders.tick();
  }

  const trainers = () => q('SELECT * FROM trainers WHERE active=1 ORDER BY id').all();
  const visitsIn = (cid, month) => q('SELECT count(*) n FROM visits WHERE client_id=? AND date LIKE ?').get(cid, month + '-%').n;
  const visitDays = (cid, month) => q('SELECT date FROM visits WHERE client_id=? AND date LIKE ? ORDER BY date').all(cid, month + '-%').map((r) => r.date);
  const plans = () => q('SELECT * FROM plans WHERE active=1 ORDER BY sort').all();
  const club = () => { const { phone, address, weekday, weekend, rules, rulesUrl, privacyUrl } = G(); return { phone, address, weekday, weekend, rules, rulesUrl, privacyUrl }; };
  const state = (cid) => {
    const c = client(cid);
    return {
      client: { id: c.id, name: c.name, phone: c.phone, code: c.code, notify: !!c.notify, accepted: !!c.accepted }, today: today(),
      current: current(cid), memberships: memberships(cid), bookings: bookings(cid),
      orders: q('SELECT id,kind,title,total,pay,status,created FROM orders WHERE client_id=? ORDER BY id DESC LIMIT 20').all(cid),
      plans: plans(), trainers: trainers(), visits: visitsIn(cid, today().slice(0, 7)),
      products: q('SELECT * FROM products WHERE active=1 ORDER BY id').all(), club: club(), gym: { open: G().gymBooking, daysAhead: G().daysAhead, cancelHours: G().cancelHours, tables: G().tables },
    };
  };
  const setNotify = (cid, on) => q('UPDATE clients SET notify=? WHERE id=?').run(on ? 1 : 0, cid);

  /** Рахунки, за якими ще можуть прийти гроші. */
  const unpaid = () => q("SELECT id, invoice_id, total, status, created FROM orders WHERE invoice_id IS NOT NULL AND paid_at IS NULL AND (status='await' OR (status='cancelled' AND created>?))").all(new Date(clock().getTime() - 36e5).toISOString());
  const products = () => q('SELECT * FROM products WHERE active=1 AND stock>0 ORDER BY cat, name').all();

  return { role, staffIds, setRole, unpaid, products, now: clock, giveCode, cartLines, undoVisit, adjust, editClient, viewOf: view, settings, club, plans, plan, trainers, visitsIn, visitDays, cards, startOf, gymBlock, asks, ask, openAsk, closeAsk, askText, askButtons, setSource, fullName, setName, rename, deskButtons, unlink, addClient, byPhone, accept, deskOrder, refund, register, byTg, client, state, memberships, current, freeze, unfreeze, orderPlan, orderBar, order, setInvoice, byInvoice, markPaid, cancelOrder,
    handOut, slots, book, cancelBooking, bookings, answerRequest, checkin, find, adminState, audience, bridge, tick, setNotify, today, grant };
}
module.exports = { makeCore, UserError, normPhone, SOURCES, NO_BOOKING };

};
MODS["reminders"] = (require, module, exports) => {
'use strict';
const T = require('./time');
const { days, visits } = require('./chat');

/**
 * Тихі нагадування. Правила, щоб не набридати:
 *   без звуку; лише тим, хто не вимкнув повідомлення; кожне один раз;
 *   про абонемент не більше одного на день і тільки з 11:00 до 20:00.
 */
function makeReminders(db, { clock, send, settings }) {
  const q = (s) => db.prepare(s);
  const quiet = (id, text, rows) => send(id, text, rows, { silent: true });
  const once = (key) => q('INSERT OR IGNORE INTO sent(key,at) VALUES(?,?)').run(key, clock().toISOString()).changes === 1;
  const today = () => T.day(clock());
  const seen = (key) => !!q('SELECT 1 FROM sent WHERE key=?').get(key);
  /** Не більше одного на день: якщо сьогодні вже писали, це нагадування почекає до завтра. */
  const daily = (c, key, text, rows) => { if (seen(key) || !once(`day:${c}:${today()}`)) return; once(key); quiet(q('SELECT tg_id FROM clients WHERE id=?').get(c).tg_id, text, rows); };
  const later = (m) => q('SELECT 1 FROM memberships WHERE client_id=? AND cancelled=0 AND ends>?').get(m.client_id, m.ends);
  const renew = (m) => [[['Продовжити', q('SELECT 1 FROM plans WHERE id=? AND active=1').get(m.plan_id) ? `p:${m.plan_id}` : 'plans']]];
  const LISTEN = 'c.tg_id IS NOT NULL AND c.notify=1';

  function memberships() {
    const t = today();
    for (const m of q(`SELECT m.* FROM memberships m JOIN clients c ON c.id=m.client_id WHERE ${LISTEN} AND m.cancelled=0 AND m.starts<=? AND m.ends BETWEEN ? AND ? AND (m.visits_left IS NULL OR m.visits_left>0) ORDER BY m.ends`).all(t, t, T.addDays(t, 2))) {
      const left = T.diffDays(t, m.ends) + 1;
      if (later(m)) continue;
      const rest = m.visits_left != null ? `\nЛишилось ${visits(m.visits_left)}` : '';
      daily(m.client_id, `end:${m.id}:${m.ends}:${left === 1 ? 1 : 3}`, (left === 1 ? `Сьогодні останній день абонемента «${m.name}»` : `Абонемент «${m.name}» діє ще ${days(left)}, до ${T.ua(m.ends)}`) + rest, renew(m));
    }
    for (const m of q(`SELECT m.* FROM memberships m JOIN clients c ON c.id=m.client_id WHERE ${LISTEN} AND m.cancelled=0 AND m.frozen_to=?`).all(t))
      daily(m.client_id, `thaw:${m.id}:${t}`, `Завтра абонемент «${m.name}» знову діє, до ${T.ua(m.ends)}`);
    for (const c of q(`SELECT c.id, c.ext FROM clients c WHERE ${LISTEN} AND c.ext IS NOT NULL`).all())
      if (String(JSON.parse(c.ext).birth || '').startsWith(`${t.slice(8)}.${t.slice(5, 7)}.`)) daily(c.id, `bday:${c.id}:${t.slice(0, 4)}`, 'З днем народження! 🎉\nГарного року й сильних тренувань. Команда LEVEL NINE');
  }

  /** За годину до того, як скасувати вже не можна. Для ранкових тренувань напередодні о 19:00. */
  function bookings() {
    const now = T.stamp(clock()), t = now.slice(0, 10), h = settings().cancelHours;
    const at = (date, min) => (min < 0 ? `${T.addDays(date, Math.floor(min / 1440))}T${T.toHM(((min % 1440) + 1440) % 1440)}` : `${date}T${T.toHM(min)}`);
    for (const b of q(`SELECT b.*, c.tg_id, t.name trainer FROM bookings b JOIN clients c ON c.id=b.client_id LEFT JOIN trainers t ON t.id=b.trainer_id WHERE ${LISTEN} AND b.status='booked' AND b.date IN (?,?)`).all(t, T.addDays(t, 1))) {
      const start = T.toMin(b.time), early = start - (h + 1) * 60, when = early < 480 ? `${T.addDays(b.date, -1)}T19:00` : at(b.date, early), last = at(b.date, start - h * 60);
      if (now < when || now >= `${b.date}T${b.time}` || T.stamp(new Date(b.created)) >= when || !once(`book:${b.id}`)) continue;
      const free = now <= last ? `\nЯкщо не вийде, скасуй до ${last.slice(11)}${last.slice(0, 10) === t ? '' : ` ${T.ua(last.slice(0, 10)).slice(0, 5)}`}` : '';
      quiet(b.tg_id, `${b.date === t ? 'Сьогодні' : 'Завтра'} о ${b.time} ${b.kind === 'gym' ? 'тренування в залі' : `тренування, ${b.trainer}`}${free}`, [[['Мої тренування', 'my']]]);
    }
  }

  function tick() {
    const hm = T.stamp(clock()).slice(11);
    if (hm >= '08:00' && hm < '22:00') bookings();
    if (hm >= '11:00' && hm < '20:00') memberships();
  }
  /** Одразу після відмітки приходу: скільки занять лишилось. Безлімітним не пишемо. */
  function visited(c, m) {
    if (!c.tg_id || !c.notify || m.visits_left == null) return;
    if (m.visits_left > 0) quiet(c.tg_id, `Гарного тренування! 💪\nЛишилось ${visits(m.visits_left)}, абонемент діє до ${T.ua(m.ends)}`);
    else if (q("SELECT 1 FROM memberships WHERE client_id=? AND cancelled=0 AND starts>?").get(c.id, today())) quiet(c.tg_id, `Гарного тренування! 💪\nЦе останнє заняття за абонементом «${m.name}». Наступний починається завтра`);
    else quiet(c.tg_id, `Гарного тренування! 💪\nЦе останнє заняття за абонементом «${m.name}»`, renew(m));
  }
  return { tick, visited };
}
module.exports = { makeReminders };

};
MODS["staff"] = (require, module, exports) => {
'use strict';
const fs = require('fs');
const path = require('path');
const T = require('./time');
const { UserError } = require('./errors');
const { int, str, hours } = require('./settings');
const { SOURCES } = require('./core');

const fail = (m) => { throw new UserError(m); };

/** Дії рецепції та власника. Правила абонементів живуть у core.js. */
function makeStaff(db, core, { clock = () => new Date(), send = () => {}, photosDir = null } = {}) {
  const q = (s) => db.prepare(s);
  const plan = (id) => q('SELECT * FROM plans WHERE id=?').get(id) || fail('Обери абонемент');

  // ---------- рецепція ----------
  function card(cid) {
    const c = core.client(cid);
    return {
      client: { id: c.id, name: c.name, phone: c.phone, code: c.code, tg: !!c.tg_id, note: c.note || '', birth: c.birth || '' }, memberships: core.memberships(cid), bookings: core.bookings(cid),
      orders: q('SELECT id,kind,title,total,status,paid_at,paid_how,created FROM orders WHERE client_id=? ORDER BY id DESC LIMIT 15').all(cid),
    };
  }
  const addClient = (b) => core.addClient(str(b.name, 80, 'Ім’я'), b.phone);
  const rename = (b) => { core.client(b.id); core.rename(b.id, b.name); return card(b.id); };

  /** Учасники сімейного абонемента: відомі за телефоном або нові. */
  const memberIds = (list) => (Array.isArray(list) ? list : []).map((m) => (core.byPhone(m.phone) || core.addClient(str(m.name, 80, 'Ім’я учасника'), m.phone)).id);
  const sell = db.transaction((b, by) => {
    const p = plan(b.planId), c = core.client(b.clientId);
    const t = core.today(), starts = b.starts || undefined;
    if (starts && !(T.isDate(starts) && starts >= t && starts <= T.addDays(t, 60))) fail('Почати можна від сьогодні й не пізніше ніж за 60 днів');
    const o = core.deskOrder(c.id, p.id), discount = b.discount ? int(b.discount, 1, o.total, 'Знижка') : 0;
    if (discount) q('UPDATE orders SET total=total-?, discount=? WHERE id=?').run(discount, discount, o.id);
    core.markPaid(o.id, by, { how: b.how, starts, members: p.people > 1 ? memberIds(b.members) : [] });
    return card(c.id);
  });
  /** Абонемент, куплений раніше повз бота: лише записуємо, без продажу й без завдання для Instasport. */
  const existing = db.transaction((b) => {
    const p = plan(b.planId), c = core.client(b.clientId), t = core.today();
    if (core.memberships(c.id).some((m) => ['active', 'frozen', 'waiting'].includes(m.status))) fail('У клієнта вже є чинний абонемент');
    if (!T.isDate(b.ends) || b.ends < t || b.ends > T.addDays(t, 800)) fail('Вкажи, до якого числа діє абонемент');
    const visits = p.visits == null ? null : int(b.visits, 1, p.visits, 'Лишилось занять');
    const freezes = p.freeze_count ? int(b.freezes, 0, p.freeze_count, 'Лишилось заморозок') : 0;
    const from = T.addDays(b.ends, 1 - p.days);
    q('INSERT INTO memberships(client_id,plan_id,name,starts,ends,visits_left,freezes_left,freeze_days,source,created) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(c.id, p.id, p.name, from < t ? from : t, b.ends, visits, freezes, p.freeze_days, 'before', clock().toISOString());
    return card(c.id);
  });
  /** Рецепція може скасувати запис і пізніше, ніж клієнт. */
  const unbook = db.transaction((id) => {
    const b = q("SELECT * FROM bookings WHERE id=? AND status IN ('booked','request')").get(id) || fail('Запис не знайдено');
    q("UPDATE bookings SET status='cancelled' WHERE id=?").run(id);
    const c = core.client(b.client_id);
    if (c.tg_id) send(c.tg_id, `Запис на ${T.ua(b.date)} о ${b.time} скасовано`);
    return card(c.id);
  });
  /** У кого абонемент закінчується за тиждень і наступного ще немає. */
  function ending() {
    const t = core.today();
    return q(`SELECT c.id, c.name, c.phone, m.name plan, max(m.ends) ends FROM memberships m JOIN clients c ON c.id=m.client_id WHERE m.cancelled=0
      GROUP BY c.id HAVING max(m.ends) BETWEEN ? AND ? ORDER BY ends`).all(t, T.addDays(t, 6));
  }

  // ---------- власник ----------
  function stats() {
    const now = core.today(), month = now.slice(0, 7), prev = T.addDays(month + '-01', -1).slice(0, 7);
    const zero = () => ({ total: 0, plan: 0, bar: 0, cash: 0, card: 0, online: 0 });
    const out = { today: zero(), month: zero(), prev: zero() }, plans = {};
    for (const o of q("SELECT kind,title,total,paid_at,paid_how FROM orders WHERE paid_at>=? AND status<>'refunded'").all(T.addDays(prev + '-01', -1))) {
      const d = T.day(new Date(o.paid_at));
      const into = [d === now && 'today', d.slice(0, 7) === month && 'month', d.slice(0, 7) === prev && 'prev'].filter(Boolean);
      for (const k of into) { out[k].total += o.total; out[k][o.kind] += o.total; if (o.paid_how in out[k]) out[k][o.paid_how] += o.total; }
      if (o.kind === 'plan' && d.slice(0, 7) === month) { const p = (plans[o.title] = plans[o.title] || { name: o.title, n: 0, sum: 0 }); p.n += 1; p.sum += o.total; }
    }
    return {
      ...out, byPlan: Object.values(plans).sort((a, b) => b.sum - a.sum),
      active: q('SELECT count(DISTINCT client_id) n FROM memberships WHERE cancelled=0 AND starts<=? AND ends>=? AND (visits_left IS NULL OR visits_left>0)').get(now, now).n,
      sources: SOURCES.map(([k, name]) => ({ name, n: q('SELECT count(*) n FROM clients WHERE source=?').get(k).n })).filter((x) => x.n).sort((a, b) => b.n - a.n),
      clients: q('SELECT count(*) n FROM clients').get().n, inBot: q('SELECT count(*) n FROM clients WHERE tg_id IS NOT NULL').get().n,
      visitsMonth: q('SELECT count(*) n FROM visits WHERE date>=?').get(month + '-01').n,
    };
  }
  const manageState = () => ({
    stats: stats(), settings: core.settings.get(), plans: q('SELECT * FROM plans ORDER BY active DESC, sort').all(),
    trainers: q('SELECT * FROM trainers ORDER BY active DESC, id').all(), products: q('SELECT * FROM products ORDER BY active DESC, cat, id').all(),
  });
  function save(table, id, row) {
    const k = Object.keys(row);
    if (id) {
      if (!q(`UPDATE ${table} SET ${k.map((x) => x + '=?').join()} WHERE id=?`).run(...Object.values(row), id).changes) fail('Запис не знайдено');
      return id;
    }
    return q(`INSERT INTO ${table}(${k.join()}) VALUES(${k.map(() => '?').join()})`).run(...Object.values(row)).lastInsertRowid;
  }
  function savePlan(b) {
    const old = b.id ? plan(b.id) : null, people = int(b.people || 1, 1, 6, 'Скільки людей');
    const freezes = int(b.freeze_count || 0, 0, 12, 'Кількість заморозок');
    const row = {
      grp: str(b.grp, 30, 'Група'), name: str(b.name, 60, 'Назва'), sub: str(b.sub, 120, 'Опис', false), price: old && old.trial ? 0 : int(b.price, 1, 1000000, 'Ціна'),
      days: int(b.days, 1, 800, 'Термін, днів'), visits: b.visits === '' || b.visits == null ? null : int(b.visits, 1, 500, 'Занять'),
      freeze_count: freezes, freeze_days: freezes ? int(b.freeze_days, 1, 90, 'Днів заморозки') : 0, people,
      desk_only: people > 1 || (old && old.trial) || b.desk_only ? 1 : 0, active: b.active ? 1 : 0,
    };
    if (!old) row.sort = q('SELECT coalesce(max(sort),0)+1 n FROM plans').get().n;
    return save('plans', b.id, row);
  }
  function saveTrainer(b) {
    const days = [...new Set(String(b.days || ''))].filter((d) => /[1-7]/.test(d)).sort().join('');
    if (!days) fail('Обери хоча б один день');
    return save('trainers', b.id, { name: str(b.name, 60, 'Ім’я'), about: str(b.about, 160, 'Опис', false), hours: hours(b.hours, 'Години'), days, active: b.active ? 1 : 0 });
  }
  const saveProduct = (b) => save('products', b.id, { cat: str(b.cat, 30, 'Розділ'), name: str(b.name, 80, 'Назва'), price: int(b.price, 1, 100000, 'Ціна'), stock: int(b.stock, 0, 100000, 'Залишок'), active: b.active ? 1 : 0 });
  function savePhoto(id, buf) {
    const p = q('SELECT * FROM products WHERE id=?').get(id) || fail('Товар не знайдено');
    if (!(buf.length > 100 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) fail('Це не схоже на фото');
    fs.mkdirSync(photosDir, { recursive: true });
    const name = `p${p.id}-${clock().getTime()}.jpg`;
    fs.writeFileSync(path.join(photosDir, name), buf);
    q('UPDATE products SET photo=? WHERE id=?').run(name, p.id);
    if (p.photo && p.photo !== name) fs.rmSync(path.join(photosDir, p.photo), { force: true });
    return name;
  }
  return { card, addClient, rename, sell, existing, unbook, ending, stats, manageState, savePlan, saveTrainer, saveProduct, savePhoto };
}
module.exports = { makeStaff };

};
MODS["desk-api"] = (require, module, exports) => {
'use strict';
const path = require('path');
const fs = require('fs');
const T = require('./time');
const { UserError } = require('./errors');
const { makeTeam } = require('./team');
const { makeTill } = require('./till');
const { makePeople } = require('./people');
const { makeReports } = require('./reports');
const { readClients, readGoods } = require('./import');
const { money } = require('./instasport');

const fail = (m) => { throw new UserError(m); };
const HOW = { cash: 'готівка', card: 'термінал', free: 'безкоштовно' };

/** Дії сайту рецепції. Кожна знає, хто її робить, і лишає рядок у журналі. */
function makeDeskApi({ db, core, staff, cfg, importer = null, broadcast = () => 0, clock = () => new Date() }) {
  const q = (s) => db.prepare(s);
  const team = makeTeam(db, { clock }), till = makeTill(db, core, { clock, nameOf: team.nameOf });
  const people = makePeople(db, core, importer), reports = makeReports(db, core, { nameOf: team.nameOf });
  const rev = () => `${core.today()}:${q('SELECT total_changes() n').get().n}`;
  const name = (id) => core.client(id).name;
  const cashNeedsShift = (b) => { if (b.how === 'cash' && !till.shift()) fail('Спершу відкрий зміну: готівку треба десь рахувати'); };

  // список людей однаковий для всіх екранів: рахуємо його заново, лише коли щось змінилось
  let dirAt = '', dirRows = [];
  const dir = () => { const r = rev(); if (r !== dirAt) { dirRows = people.rows(); dirAt = r; } return dirRows; };

  function card(id) {
    const c = staff.card(id), t = core.today(), row = core.client(id), ext = JSON.parse(row.ext || '{}');
    const all = q('SELECT * FROM memberships WHERE client_id=? ORDER BY ends DESC, id DESC LIMIT 12').all(id).map((m) => core.viewOf(m));
    const v = q('SELECT v.id, v.at, v.locker, v.out_at FROM visits v WHERE v.client_id=? AND v.date=?').get(id, t);
    return {
      ...c, memberships: all, current: core.current(id), today: v ? { id: v.id, at: T.stamp(new Date(v.at)).slice(11), locker: v.locker, out: !!v.out_at } : null,
      visits: q('SELECT date FROM visits WHERE client_id=? AND date>=? ORDER BY date').all(id, T.addDays(t, -181)).map((x) => x.date),
      visitsAll: q('SELECT count(*) n FROM visits WHERE client_id=?').get(id).n, before: Number(ext.visits) || 0,
      spent: q("SELECT coalesce(sum(total),0) n FROM orders WHERE client_id=? AND paid_at IS NOT NULL AND status<>'refunded'").get(id).n,
      balance: row.ext ? String(ext.balance || '') : '', since: T.dayOf(row.created), source: row.source, asks: core.asks(id), journal: team.journal({ cid: id, limit: 12 }), sellTrial: !all.length,
    };
  }
  const after = (id) => ({ card: card(id) });

  function state(b, me) {
    const r = rev();
    if (b.rev === r) return { same: true };
    const s = core.adminState(), t = core.today(), rows = dir(), n = (tag) => rows.filter((x) => x.s.includes(tag)).length, cfgNow = core.settings.get();
    return {
      rev: r, today: t, me: { id: me.id, name: me.name, role: me.role }, demo: cfg.demo, bot: cfg.botName || '', backend: core.bridge.backend,
      shift: till.now(), orders: s.orders, requests: s.requests, asks: core.asks().map(({ tg_id, ...a }) => ({ ...a, tg: !!tg_id })), sync: s.sync,
      visits: q(`SELECT v.id, v.at, v.locker, v.out_at, v.client_id cid, c.name, m.name plan, m.visits_left l, m.ends e, m.starts st FROM visits v JOIN clients c ON c.id=v.client_id JOIN memberships m ON m.id=v.membership_id WHERE v.date=? ORDER BY v.id DESC`).all(t)
        .map((v) => ({ ...v, at: T.stamp(new Date(v.at)).slice(11), out: !!v.out_at, d: T.diffDays(t, v.e) + 1 })),
      plans: core.plans(), products: q('SELECT * FROM products WHERE active=1 ORDER BY cat, name').all(), counts: Object.fromEntries(people.LABELS.map(([k]) => [k, n(k)])), people: rows.length,
      club: { scanner: !!cfgNow.scanner, lockers: cfgNow.lockers || 0, tables: cfgNow.tables || 0, weekday: cfgNow.weekday, weekend: cfgNow.weekend }, list: importer ? importer.info() : { n: 0 },
    };
  }

  const all = {
    state,
    dir: () => ({ rows: dir(), labels: people.LABELS }),
    card: (b) => {
      if (b.ext) { // людина є лише у списку з Instasport: картка з'являється, коли її відкрили
        const r = importer && importer.waiting().find((x) => x.ext_id === String(b.ext));
        if (r) importer.pull(r.phone);
        return card((q('SELECT id FROM clients WHERE ext_id=?').get(String(b.ext)) || (r && core.byPhone(r.phone)) || fail('Список змінився. Пошукай ще раз')).id);
      }
      return card(b.id);
    },
    checkin: (b, me) => {
      const r = core.checkin(b.id, me.by);
      if (!r.again) team.note(me.by, 'visit', `Прихід: ${r.membership.name}${r.membership.visits_left != null ? `, лишилось ${r.membership.visits_left}` : ''}`, { cid: b.id });
      return { ...after(b.id), again: r.again, visit: r.visit };
    },
    undo: (b, me) => { const cid = core.undoVisit(b.id); team.note(me.by, 'undo', 'Скасовано прихід', { cid }); return after(cid); },
    locker: (b) => {
      const v = q('SELECT * FROM visits WHERE id=? AND date=?').get(b.id, core.today()) || fail('Прихід не знайдено'), max = core.settings.get().lockers || 0;
      if (b.out) { q('UPDATE visits SET out_at=? WHERE id=?').run(clock().toISOString(), v.id); return after(v.client_id); }
      const n = b.n === '' || b.n == null ? null : Number(b.n);
      if (n != null && !(Number.isInteger(n) && n >= 1 && n <= max)) fail(`Шафка: число від 1 до ${max}`);
      const taken = n && q('SELECT c.name FROM visits v JOIN clients c ON c.id=v.client_id WHERE v.date=? AND v.locker=? AND v.out_at IS NULL AND v.id<>?').get(core.today(), n, v.id);
      if (taken) fail(`Шафка ${n} зайнята: ${taken.name}`);
      q('UPDATE visits SET locker=?, out_at=NULL WHERE id=?').run(n, v.id);
      return after(v.client_id);
    },
    'client/add': (b, me) => {
      if (importer) importer.pull(b.phone);
      const known = core.byPhone(b.phone);
      if (known) return { ...after(known.id), known: true };
      const c = core.addClient(core.fullName(b.name), b.phone);
      if (b.birth || b.note) core.editClient(c.id, { birth: b.birth, note: b.note });
      if (b.source) core.setSource(c.id, b.source);
      team.note(me.by, 'client', `Новий клієнт: ${c.name}`, { cid: c.id });
      return after(c.id);
    },
    'client/edit': (b, me) => {
      const old = core.client(b.id), c = core.editClient(b.id, b), was = [old.name !== c.name && `ім’я було «${old.name}»`, old.phone !== c.phone && `номер був ${old.phone}`].filter(Boolean);
      if (b.source) core.setSource(b.id, b.source);
      if (was.length) team.note(me.by, 'client', `Змінено дані: ${was.join(', ')}`, { cid: c.id });
      return after(b.id);
    },
    sell: (b, me) => {
      cashNeedsShift(b);
      staff.sell(b, me.by);
      const o = q('SELECT * FROM orders WHERE client_id=? AND plan_id=? ORDER BY paid_at DESC, id DESC').get(b.clientId, b.planId);
      team.note(me.by, 'sale', `${o.title}, ${HOW[o.paid_how]}${o.discount ? `, знижка ${money(o.discount)}` : ''}`, { cid: b.clientId, amount: o.total });
      return { ...after(b.clientId), order: o.id };
    },
    existing: (b, me) => { staff.existing(b); team.note(me.by, 'plan', 'Записано раніше куплений абонемент', { cid: b.clientId }); return after(b.clientId); },
    freeze: (b, me) => { const m = core.freeze(b.clientId, b.id, b.days); team.note(me.by, 'freeze', `Заморожено «${m.name}» до ${T.ua(m.frozen_to)}`, { cid: b.clientId }); return after(b.clientId); },
    unfreeze: (b, me) => { const m = core.unfreeze(b.clientId, b.id); team.note(me.by, 'freeze', `Розморожено «${m.name}»`, { cid: b.clientId }); return after(b.clientId); },
    unbook: (b) => after(staff.unbook(b.id).client.id),
    bar: (b, me) => {
      cashNeedsShift(b);
      const r = till.sellBar(b, me.by);
      team.note(me.by, 'bar', r.title, { cid: b.clientId || null, amount: r.total });
      return r;
    },
    order: (b, me) => {
      const o = core.order(b.id), c = core.client(o.client_id);
      if (b.action === 'paid') {
        cashNeedsShift(b);
        if (core.markPaid(b.id, me.by, { how: b.how }).again) fail('Цю заявку вже оброблено');
        team.note(me.by, o.kind === 'plan' ? 'sale' : 'bar', `${o.title}, ${HOW[o.total ? b.how : 'free']}`, { cid: c.id, amount: o.total });
        if (o.kind === 'bar' && b.done) core.handOut(b.id);
      } else if (b.action === 'done') core.handOut(b.id);
      else { core.cancelOrder(b.id); team.note(me.by, 'undo', `Скасовано заявку «${o.title}»`, { cid: c.id }); }
      return true;
    },
    request: (b) => core.answerRequest(b.id, !!b.ok),
    ask: (b, me) => { const a = core.closeAsk(b.id, me.by, { ok: b.ok !== false, reply: b.reply }); team.note(me.by, 'client', `${b.ok === false ? 'Відхилено' : 'Виконано'} звернення: ${a.text.slice(0, 120)}`, { cid: a.client_id }); return true; },
    sync: (b, me) => core.bridge.done(b.id, me.by),
    till: (b) => {
      const s = till.now(), day = core.today(), from = s ? (s.opened_at < T.startUtc(day) ? s.opened_at : T.startUtc(day)) : T.startUtc(day);
      if (b.shift) { const x = q('SELECT * FROM shifts WHERE id=?').get(b.shift) || fail('Зміну не знайдено'); return { ops: till.ops(x.opened_at, x.closed_at || undefined) }; }
      return { shift: s, expected: s ? null : till.expected(), ops: till.ops(from), past: till.shifts(30) };
    },
    'shift/open': (b, me) => { const s = till.openShift(b, me.by); team.note(me.by, 'cash', 'Відкрито зміну', { amount: s.cash_start }); return s; },
    'shift/close': (b, me) => { const s = till.closeShift(b, me.by), d = s.cash_end - s.cash_must, c = s.card_end == null ? 0 : s.card_end - s.card_must; const bad = [d && `${d > 0 ? 'лишок' : 'нестача'} ${money(Math.abs(d))}`, c && `на терміналі на ${money(Math.abs(c))} ${c > 0 ? 'більше' : 'менше'}`].filter(Boolean).join(', '); if (bad) broadcast(core.staffIds('owner'), `⚠️ Каса не зійшлася: ${bad}\n${me.name}: ${s.note}`); team.note(me.by, 'cash', `Закрито зміну${bad ? `, ${bad}: ${s.note}` : s.card_end == null ? ', каса зійшлася, термінал не звіряли' : ', каса й термінал зійшлися'}`, { amount: s.cash_end }); return s; },
    cash: (b, me) => { const s = till.cash(b, me.by); team.note(me.by, 'cash', `${b.kind === 'in' ? 'Внесено' : 'Видано'}: ${b.note}`, { amount: b.kind === 'in' ? Number(b.amount) : -Number(b.amount) }); return s; },
    stock: (b, me) => {
      const p = till.stock(b, me.by), d = p.stock - p.was;
      team.note(me.by, 'stock', `${{ in: 'Прийнято', off: 'Списано', count: 'Перераховано' }[b.op]}: ${p.name}, ${d > 0 ? '+' : ''}${d}, стало ${p.stock}${b.note ? `. ${String(b.note).trim()}` : ''}`);
      return p;
    },
    moves: (b) => till.moves(b.id),
  };

  const owner = {
    refund: (b, me) => {
      const o = core.order(b.id);
      if (o.paid_how === 'cash' && !till.shift()) fail('Спершу відкрий зміну: гроші віддають із каси');
      core.refund(b.id, { by: me.by, restock: !!b.restock });
      team.note(me.by, 'refund', `Повернення: ${o.title}`, { cid: o.client_id, amount: -o.total });
      return o.client_id ? after(o.client_id) : {};
    },
    adjust: (b, me) => {
      const old = core.memberships(b.clientId).find((m) => m.id === b.id), m = core.adjust(b.clientId, b.id, { ends: b.ends, visits: b.visits == null || b.visits === '' ? null : Number(b.visits), why: b.why });
      team.note(me.by, 'plan', `Змінено «${m.name}»: ${[old.ends !== m.ends && `до ${T.ua(m.ends)} (було ${T.ua(old.ends)})`, old.visits_left !== m.visits_left && `занять ${m.visits_left} (було ${old.visits_left})`].filter(Boolean).join(', ') || 'без змін'}. ${String(b.why).trim()}`, { cid: b.clientId });
      return after(b.clientId);
    },
    report: (b) => reports.overview(b.from, b.to),
    'report/rows': (b) => { if (!T.isDate(b.from) || !T.isDate(b.to)) fail('Перевір період'); return reports.rows(b.from, b.to); },
    journal: (b) => team.journal({ before: b.before || null }),
    setup: () => ({ settings: core.settings.get(), team: team.list(), plans: q('SELECT * FROM plans ORDER BY active DESC, sort').all(), products: q('SELECT * FROM products ORDER BY active DESC, cat, name').all() }),
    settings: (b, me) => { const s = core.settings.set(b); team.note(me.by, 'setup', 'Змінено налаштування клубу'); return s; },
    team: (b, me) => { const id = team.save(b); team.note(me.by, 'setup', `Працівник: ${String(b.name).trim()}${b.active === false ? ', доступ вимкнено' : ''}`); return id; },
    plan: (b, me) => { const old = b.id && q('SELECT * FROM plans WHERE id=?').get(b.id), id = staff.savePlan(b); team.note(me.by, 'setup', `Абонемент «${String(b.name).trim()}»${old && old.price !== Number(b.price) ? `, ціна ${money(old.price)} → ${money(Number(b.price))}` : ''}`); return id; },
    product: db.transaction((b, me) => {
      const old = b.id ? q('SELECT * FROM products WHERE id=?').get(b.id) || fail('Товар не знайдено') : null, code = String(b.barcode || '').replace(/\s/g, '');
      if (code && !/^[\w-]{4,40}$/.test(code)) fail('Штрих-код: від 4 до 40 цифр або літер');
      if (code && q('SELECT 1 FROM products WHERE barcode=? AND id<>?').get(code, b.id || 0)) fail('Такий штрих-код уже має інший товар');
      const cost = b.cost === '' || b.cost == null ? null : Number(b.cost), low = Number(b.low);
      if (cost != null && !(Number.isInteger(cost) && cost >= 0 && cost <= 100000)) fail('Закупівельна ціна: потрібне ціле число');
      if (!(Number.isInteger(low) && low >= 0 && low <= 1000)) fail('Попереджати, коли лишиться: потрібне число');
      const id = Number(staff.saveProduct({ ...b, stock: old ? old.stock : b.stock })); // залишок міняють лише через склад
      q('UPDATE products SET cost=?, barcode=?, low=? WHERE id=?').run(cost, code || null, low, id);
      team.note(me.by, 'setup', `Товар «${String(b.name).trim()}»${old && old.price !== Number(b.price) ? `, ціна ${money(old.price)} → ${money(Number(b.price))}` : ''}`);
      return id;
    }),
    reach: () => ({ all: people.reach('all').length, ...Object.fromEntries(people.LABELS.map(([k]) => [k, people.reach(k).length])) }),
    broadcast: (b, me) => {
      const text = String(b.text || '').trim(), btn = String(b.button || '').trim(), url = String(b.url || '').trim();
      if (!text || text.length > 1000) fail('Напиши текст, до 1000 символів');
      if (url && !/^https:\/\/\S+$/.test(url)) fail('Посилання має починатися з https://');
      if (!!btn !== !!url) fail('Для кнопки потрібні і назва, і посилання');
      const ids = people.reach(b.tag);
      if (!ids.length) fail('У цій групі поки нікого немає в боті');
      const n = broadcast(ids, text, btn ? { text: btn, url } : undefined);
      team.note(me.by, 'setup', `Розсилка на ${n}: ${text.slice(0, 80)}`);
      return n;
    },
  };

  /** Файл зі списком клієнтів: спершу показуємо, що в ньому, і лише потім записуємо. */
  /** Товари: додаємо лише нові назви, свої ціни й залишки не чіпаємо. */
  function importGoods(buf, apply, me) {
    const have = new Set(q('SELECT name FROM products').all().map((p) => p.name.toLocaleLowerCase('uk'))), list = readGoods(buf), fresh = list.filter((g) => !have.has(g.name.toLocaleLowerCase('uk')));
    if (apply) {
      db.transaction(() => fresh.forEach((g) => q('INSERT INTO products(cat,name,price,stock,barcode) VALUES(?,?,?,?,?)').run(g.cat, g.name, g.price, g.stock, g.barcode || null)))();
      team.note(me.by, 'setup', `Додано товарів з файлу: ${fresh.length}`);
    }
    return { total: list.length, fresh: fresh.length };
  }
  function importFile(buf, apply, me, freezes = false) {
    if (!importer || core.bridge.backend !== 'instasport') fail('Ми вже працюємо на своїй базі. Старий файл затер би нові дані');
    const rows = readClients(buf);
    if (apply === 'all') {
      if (!rows.length) fail('У файлі немає жодного клієнта');
      if (!db.memory) { const dir = path.join(cfg.dataDir, 'backups'); fs.mkdirSync(dir, { recursive: true }); q('VACUUM INTO ?').run(path.join(dir, `before-own-${T.stamp(clock()).replace(/\D/g, '')}-${Date.now() % 1e4}.sqlite`)); }
      const r = importer.everyone(rows, { freezes });
      team.note(me.by, 'setup', `Перейшли на свою систему. Клієнтів: ${r.clients}`);
      return r;
    }
    const r = apply ? importer.apply(rows) : importer.preview(rows);
    if (apply) team.note(me.by, 'setup', `Оновлено список з Instasport: ${r.total}`);
    return r;
  }
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const api = { team, till, people, reports, run, importFile, importGoods, phone: null };
  function run(action, body, me) {
    if (api.phone && action.startsWith('phone/')) return api.phone.run(action.slice(6), body); // телефон із ботом поруч із сайтом: лише в демо
    if (has(all, action)) return all[action](body, me);
    if (!has(owner, action)) return undefined;
    if (me.role !== 'owner') fail('Це може зробити лише власник');
    return owner[action](body, me);
  }
  return api;
}
module.exports = { makeDeskApi };

};
MODS["till"] = (require, module, exports) => {
'use strict';
const { UserError } = require('./errors');
const { int, str } = require('./settings');

const fail = (m) => { throw new UserError(m); };

/** Каса, зміни, продаж у барі з рецепції та склад. */
function makeTill(db, core, { clock = () => new Date(), nameOf = String } = {}) {
  const q = (s) => db.prepare(s);
  const iso = () => clock().toISOString();
  const FAR = '9999';

  // ---------- зміна ----------
  const shift = () => q('SELECT * FROM shifts WHERE closed_at IS NULL ORDER BY id DESC').get() || null;
  /** Усі гроші між двома моментами. Повернення рахуємо в той день, коли їх віддали. */
  function flow(from, to = FAR) {
    const by = (sql) => Object.fromEntries(q(sql).all(from, to).map((r) => [r.k, r.n]));
    const paid = by('SELECT paid_how k, sum(total) n FROM orders WHERE paid_at>=? AND paid_at<? GROUP BY paid_how'), back = by('SELECT paid_how k, sum(total) n FROM orders WHERE refunded_at>=? AND refunded_at<? GROUP BY paid_how');
    const kinds = by('SELECT kind k, sum(total) n FROM orders WHERE paid_at>=? AND paid_at<? GROUP BY kind'), box = by('SELECT kind k, sum(amount) n FROM cashbox WHERE at>=? AND at<? GROUP BY kind');
    const n = (o, k) => o[k] || 0;
    return { cash: n(paid, 'cash'), card: n(paid, 'card'), online: n(paid, 'online'), plan: n(kinds, 'plan'), bar: n(kinds, 'bar'),
      count: q('SELECT count(*) n FROM orders WHERE paid_at>=? AND paid_at<? AND total>0').get(from, to).n,
      backCash: n(back, 'cash'), backCard: n(back, 'card') + n(back, 'online'), in: n(box, 'in'), out: n(box, 'out') };
  }
  const must = (start, f) => start + f.cash - f.backCash + f.in - f.out;
  /** Що має показати термінал: оплати карткою від минулого закриття каси, мінус повернення на картку. Продажі між змінами теж сюди. */
  function cardMust(s) {
    const last = q('SELECT closed_at FROM shifts WHERE closed_at IS NOT NULL AND id<? ORDER BY id DESC').get(s.id), from = last ? last.closed_at : s.opened_at.slice(0, 10);
    const sum = (col) => q(`SELECT coalesce(sum(total),0) n FROM orders WHERE paid_how='card' AND ${col}>=?`).get(from).n;
    return sum('paid_at') - sum('refunded_at');
  }
  const wrap = (s) => { const f = flow(s.opened_at, s.closed_at || FAR); return { ...s, opened_by: nameOf(s.opened_by), closed_by: s.closed_by && nameOf(s.closed_by), flow: f, must: s.closed_at ? s.cash_must : must(s.cash_start, f), card_must: s.closed_at ? s.card_must : cardMust(s) }; };
  /** Скільки готівки має лежати в касі перед відкриттям: з минулої зміни плюс те, що продали між змінами. */
  function expected() {
    const last = q('SELECT * FROM shifts WHERE closed_at IS NOT NULL ORDER BY id DESC').get();
    return last ? must(last.cash_end, flow(last.closed_at)) : null;
  }
  const openShift = db.transaction((b, by) => {
    if (shift()) fail('Зміна вже відкрита');
    q('INSERT INTO shifts(opened_at,opened_by,cash_start) VALUES(?,?,?)').run(iso(), by, int(b.cash, 0, 1e7, 'Готівка в касі'));
    return wrap(shift());
  });
  const closeShift = db.transaction((b, by) => {
    const s = shift() || fail('Зміна не відкрита'), cash = int(b.cash, 0, 1e7, 'Готівка в касі'), sum = must(s.cash_start, flow(s.opened_at)), note = str(b.note, 300, 'Примітка', false);
    const term = cardMust(s), card = b.card === '' || b.card == null ? null : Number(b.card); // порожньо: термінал не звіряли
    if (card != null && !(Number.isInteger(card) && Math.abs(card) <= 1e7)) fail('Сума з термінала: впиши число без копійок');
    if (cash !== sum && note.length < 3) fail('Каса не сходиться. Напиши чому');
    if (card != null && card !== term && note.length < 3) fail('Термінал не сходиться. Напиши чому');
    q('UPDATE shifts SET closed_at=?, closed_by=?, cash_must=?, cash_end=?, card_must=?, card_end=?, note=? WHERE id=?').run(new Date(clock().getTime() + 1).toISOString(), by, sum, cash, term, card, note || null, s.id); // +1 мс: останній продаж лишається в цій зміні
    return wrap(q('SELECT * FROM shifts WHERE id=?').get(s.id));
  });
  const cash = db.transaction((b, by) => {
    const s = shift() || fail('Спершу відкрий зміну'), kind = b.kind === 'in' ? 'in' : 'out', amount = int(b.amount, 1, 1e7, 'Сума'), note = str(b.note, 200, 'Для чого');
    if (kind === 'out' && amount > must(s.cash_start, flow(s.opened_at))) fail('У касі немає стільки готівки');
    q('INSERT INTO cashbox(kind,amount,note,by_who,at) VALUES(?,?,?,?,?)').run(kind, amount, note, by, iso());
    return wrap(s);
  });
  const now = () => { const s = shift(); return s ? wrap(s) : null; };
  const shifts = (limit = 30) => q('SELECT * FROM shifts WHERE closed_at IS NOT NULL ORDER BY id DESC LIMIT ?').all(limit).map(wrap);
  /** Стрічка операцій: продажі, повернення, внесення й видачі. */
  function ops(from, to = FAR) {
    const o = q(`SELECT o.id, o.kind, o.title, o.total, o.discount, o.status, o.paid_at, o.paid_how, o.paid_by, o.refunded_at, o.refunded_by, o.client_id, c.name FROM orders o LEFT JOIN clients c ON c.id=o.client_id
      WHERE (o.paid_at>=@a AND o.paid_at<@b) OR (o.refunded_at>=@a AND o.refunded_at<@b)`).all({ a: from, b: to }), out = [];
    for (const x of o) {
      const row = { order: x.id, title: x.title, kind: x.kind, client: x.name, clientId: x.client_id, how: x.paid_how };
      if (x.paid_at >= from && x.paid_at < to) out.push({ ...row, type: 'sale', at: x.paid_at, sum: x.total, discount: x.discount, who: nameOf(x.paid_by), back: x.status === 'refunded' });
      if (x.refunded_at && x.refunded_at >= from && x.refunded_at < to) out.push({ ...row, type: 'refund', at: x.refunded_at, sum: -x.total, who: nameOf(x.refunded_by) });
    }
    for (const x of q('SELECT * FROM cashbox WHERE at>=? AND at<?').all(from, to)) out.push({ type: x.kind, title: x.note, at: x.at, sum: x.kind === 'in' ? x.amount : -x.amount, how: 'cash', who: nameOf(x.by_who) });
    return out.sort((a, b) => b.at.localeCompare(a.at));
  }

  // ---------- бар ----------
  const sellBar = db.transaction((b, by) => {
    const c = b.clientId ? core.client(b.clientId) : null, lines = core.cartLines(b.items), full = lines.reduce((s, l) => s + l.price * l.qty, 0);
    const discount = b.discount ? int(b.discount, 1, full, 'Знижка') : 0, total = full - discount, how = total ? b.how : 'free';
    if (total && how !== 'cash' && how !== 'card') fail('Обери, як оплатили: готівка чи термінал');
    lines.forEach((l) => q('UPDATE products SET stock=stock-? WHERE id=?').run(l.qty, l.id));
    const title = lines.map((l) => `${l.name} ×${l.qty}`).join(', ');
    const id = Number(q("INSERT INTO orders(client_id,kind,items,title,total,discount,pay,status,paid_at,paid_by,paid_how,created) VALUES(?,'bar',?,?,?,?,'desk','done',?,?,?,?)")
      .run(c && c.id, JSON.stringify(lines), title, total, discount, iso(), by, how, iso()).lastInsertRowid);
    core.bridge.push('bar', { title, client: c ? c.name : 'без картки', how: { cash: 'готівка', card: 'термінал', free: 'безкоштовно' }[how], total });
    return { id, title, total };
  });

  // ---------- склад ----------
  const MOVE = { in: 'Прийнято', off: 'Списано', count: 'Перераховано', sale: 'Продаж', back: 'Повернулось' };
  const stock = db.transaction((b, by) => {
    const p = q('SELECT * FROM products WHERE id=?').get(b.id) || fail('Товар не знайдено'), n = int(b.qty, b.op === 'count' ? 0 : 1, 100000, 'Кількість'), note = str(b.note, 200, 'Примітка', b.op === 'off');
    const cost = b.op === 'in' && b.cost !== '' && b.cost != null ? int(b.cost, 0, 100000, 'Закупівельна ціна') : null;
    const rest = b.op === 'in' ? p.stock + n : b.op === 'off' ? p.stock - n : b.op === 'count' ? n : fail('Невідома дія');
    if (rest < 0) fail(`На складі лише ${p.stock}`);
    if (cost != null) q('UPDATE products SET cost=? WHERE id=?').run(cost, p.id);
    if (rest !== p.stock) {
      q('UPDATE products SET stock=? WHERE id=?').run(rest, p.id); // рядок руху додає тригер у базі
      q('UPDATE moves SET kind=?, cost=?, note=?, by_who=?, at=? WHERE id=(SELECT max(id) FROM moves WHERE product_id=?)').run(b.op, cost, note || null, by, iso(), p.id);
    }
    return { ...q('SELECT * FROM products WHERE id=?').get(p.id), was: p.stock };
  });
  const moves = (id) => q('SELECT * FROM moves WHERE product_id=? ORDER BY id DESC LIMIT 60').all(id).map((m) => ({ ...m, label: MOVE[m.kind] || m.kind, by_who: nameOf(m.by_who) }));

  return { shift, now, expected, openShift, closeShift, cash, shifts, ops, flow, sellBar, stock, moves };
}
module.exports = { makeTill };

};
MODS["people"] = (require, module, exports) => {
'use strict';
const T = require('./time');

const LIVE = ['active', 'frozen', 'waiting'];
const uaDate = (s) => { const m = String(s || '').match(/^(\d{2})\.(\d{2})\.(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
const LABELS = [['active', 'З абонементом'], ['ending', 'Закінчується'], ['lost', 'Зникають'], ['ended', 'Не продовжили'], ['new', 'Нові'], ['bday', 'День народження']];

/** Список усіх людей одним запитом: рецепція шукає в ньому миттєво, а власник бачить групи. */
function makePeople(db, core, importer = null) {
  const q = (s) => db.prepare(s);
  const ext = (s) => { try { return JSON.parse(s || '{}'); } catch { return {}; } };
  const soon = (birth, t) => { // день народження сьогодні або за тиждень
    if (!birth) return null;
    for (let i = 0; i < 7; i += 1) if (T.addDays(t, i).slice(5) === birth.slice(5)) return i;
    return null;
  };
  function rows() {
    const t = core.today(), mine = new Map(), seen = new Map();
    for (const m of q('SELECT * FROM memberships WHERE cancelled=0 ORDER BY ends').all()) { const v = core.viewOf(m, t); if (mine.has(m.client_id)) mine.get(m.client_id).push(v); else mine.set(m.client_id, [v]); }
    for (const v of q('SELECT client_id, max(date) d, count(*) n FROM visits GROUP BY client_id').all()) seen.set(v.client_id, v);
    const out = q('SELECT * FROM clients').all().map((c) => {
      const e = ext(c.ext), all = mine.get(c.id) || [], live = all.filter((m) => LIVE.includes(m.status));
      const m = live.find((x) => x.status === 'active') || live.find((x) => x.status === 'frozen') || live[0] || all.at(-1) || null;
      const mineSeen = seen.get(c.id), last = [mineSeen ? mineSeen.d : '', uaDate(e.seen)].sort().at(-1), born = c.birth || uaDate(e.birth), tags = [], b = soon(born, t);
      if (live.length) tags.push('active');
      if (live.length === 1 && m.status === 'active' && (m.daysLeft <= 7 || (m.visits_left != null && m.visits_left <= 1)) && m.total > 1) tags.push('ending');
      if (m && m.status === 'active' && m.total > 1) { const from = last > m.starts ? last : m.starts; if (T.diffDays(from, t) >= 14) tags.push('lost'); }
      if (!live.length && m && T.diffDays(m.ends < t ? m.ends : t, t) <= 60 && m.total > 1) tags.push('ended');
      if (!c.ext_id && T.diffDays(T.dayOf(c.created), t) <= 30) tags.push('new');
      if (b != null) tags.push('bday');
      return { id: c.id, n: c.name, p: c.phone, c: c.code, t: c.tg_id ? 1 : 0, w: c.tg_id && c.notify ? 1 : 0, v: last || null, b, s: tags, m: m && { n: m.name, e: m.ends, s: m.status, l: m.visits_left, d: m.daysLeft, f: m.frozen_to } };
    });
    if (importer) for (const r of q('SELECT * FROM roster r WHERE NOT EXISTS (SELECT 1 FROM clients c WHERE c.ext_id=r.ext_id OR c.phone=r.phone)').all()) {
      const e = ext(r.ext), m = importer.memberships({ plan: r.plan || '', till: r.till || '' }).filter((x) => x.ends && x.ends >= t).sort((a, b) => a.ends.localeCompare(b.ends))[0], born = uaDate(e.birth), b = soon(born, t), last = uaDate(e.seen), tags = [], left = m && T.diffDays(t, m.ends) + 1;
      if (m) { tags.push('active'); if (left <= 7 || (m.visits != null && m.visits <= 1)) tags.push('ending'); if (last && T.diffDays(last, t) >= 14) tags.push('lost'); }
      if (b != null) tags.push('bday');
      out.push({ ext: r.ext_id, n: r.name, p: r.phone, c: r.code, t: 0, w: 0, v: last || null, b, s: tags, m: m ? { n: m.plan ? m.plan.name : m.name, e: m.ends, s: 'active', l: m.visits, d: left } : null });
    }
    return out.sort((a, b) => a.n.localeCompare(b.n, 'uk'));
  }
  /** Кому піде розсилка: лише ті, хто в боті й не вимкнув повідомлення. */
  const reach = (tag) => { const ids = rows().filter((r) => r.w && (!tag || tag === 'all' || r.s.includes(tag))).map((r) => r.id); return ids.map((id) => q('SELECT tg_id FROM clients WHERE id=?').get(id).tg_id); };
  return { rows, reach, LABELS };
}
module.exports = { makePeople };

};
MODS["reports"] = (require, module, exports) => {
'use strict';
const T = require('./time');
const { UserError } = require('./errors');

const fail = (m) => { throw new UserError(m); };

/** Цифри для власника за будь-який період, поруч такий самий попередній. */
function makeReports(db, core, { nameOf = String } = {}) {
  const q = (s) => db.prepare(s);
  const zero = () => ({ total: 0, plan: 0, bar: 0, cash: 0, card: 0, online: 0, count: 0, discount: 0 });
  function money(from, to) {
    return q("SELECT o.*, p.trial FROM orders o LEFT JOIN plans p ON p.id=o.plan_id WHERE o.paid_at>=? AND o.paid_at<? AND o.status<>'refunded'").all(T.startUtc(from), T.startUtc(T.addDays(to, 1)));
  }
  function sum(list) {
    const s = zero();
    for (const o of list) { s.total += o.total; s[o.kind] += o.total; s.discount += o.discount; if (o.total) s.count += 1; if (o.paid_how in s) s[o.paid_how] += o.total; }
    return s;
  }
  /** Скільки людей купили наступний абонемент не пізніше ніж за два тижні після кінця попереднього. */
  function renewals(from, to) {
    const t = core.today(), all = new Map();
    for (const m of q('SELECT * FROM memberships WHERE cancelled=0').all()) if (T.diffDays(m.starts, m.ends) > 0) all.set(m.client_id, [...(all.get(m.client_id) || []), m]);
    let n = 0, ok = 0;
    for (const list of all.values()) for (const m of list) {
      if (m.ends < from || m.ends > to || m.ends >= t) continue;
      n += 1;
      if (list.some((x) => x.id !== m.id && x.starts > m.starts && x.starts <= T.addDays(m.ends, 14))) ok += 1;
    }
    return { n, ok };
  }
  const count = (sql, ...a) => q(sql).get(...a).n;
  const visits = (from, to) => count('SELECT count(*) n FROM visits WHERE date BETWEEN ? AND ?', from, to);
  const fresh = (from, to) => count("SELECT count(*) n FROM clients WHERE created>=? AND created<? AND ext_id IS NULL", T.startUtc(from), T.startUtc(T.addDays(to, 1)));

  function overview(from, to) {
    const t = core.today();
    if (!T.isDate(from) || !T.isDate(to) || from > to || T.diffDays(from, to) > 800) fail('Перевір період');
    const n = T.diffDays(from, to) + 1, pf = T.addDays(from, -n), pt = T.addDays(from, -1), list = money(from, to), days = {};
    for (let d = from; d <= to && d <= t; d = T.addDays(d, 1)) days[d] = { d, plan: 0, bar: 0, visits: 0 };
    const plans = {}, goods = {}, staff = {};
    for (const o of list) {
      const day = days[T.dayOf(o.paid_at)]; if (day) day[o.kind] += o.total;
      const who = nameOf(o.paid_by) || 'Інше', s = (staff[who] = staff[who] || { name: who, n: 0, sum: 0 }); s.sum += o.total; if (o.total) s.n += 1;
      if (o.kind === 'plan') { const p = (plans[o.title] = plans[o.title] || { name: o.title, n: 0, sum: 0 }); p.n += 1; p.sum += o.total; }
      else for (const l of JSON.parse(o.items || '[]')) { const g = (goods[l.name] = goods[l.name] || { name: l.name, n: 0, sum: 0, cost: 0, known: true }); g.n += l.qty; g.sum += l.qty * l.price; if (l.cost == null) g.known = false; else g.cost += l.qty * l.cost; }
    }
    for (const v of q('SELECT date, count(*) n FROM visits WHERE date BETWEEN ? AND ? GROUP BY date').all(from, to)) if (days[v.date]) days[v.date].visits = v.n;
    // завантаженість зали: середня кількість приходів у цю годину цього дня тижня
    const heat = Array.from({ length: 7 }, () => Array(24).fill(0)), seen = Array(7).fill(0), wd = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;
    const hf = T.addDays(to < t ? to : t, -Math.max(27, Math.min(n, 91) - 1)), ht = to < t ? to : t;
    for (let d = hf; d <= ht; d = T.addDays(d, 1)) seen[wd(d)] += 1;
    for (const v of q('SELECT date, at FROM visits WHERE date BETWEEN ? AND ?').all(hf, ht)) heat[wd(v.date)][T.hourOf(v.at)] += 1;
    const by = (o) => Object.values(o).sort((a, b) => b.sum - a.sum), act = (d) => count('SELECT count(DISTINCT client_id) n FROM memberships WHERE cancelled=0 AND starts<=? AND ends>=? AND (visits_left IS NULL OR visits_left>0 OR ends<?)', d, d, t);
    const back = q('SELECT count(*) n, coalesce(sum(total),0) sum FROM orders WHERE refunded_at>=? AND refunded_at<?').get(T.startUtc(from), T.startUtc(T.addDays(to, 1)));
    return {
      from, to, prevFrom: pf, prevTo: pt, now: { ...sum(list), visits: visits(from, to), fresh: fresh(from, to), renew: renewals(from, to), active: act(to < t ? to : t) },
      prev: { ...sum(money(pf, pt)), visits: visits(pf, pt), fresh: fresh(pf, pt), renew: renewals(pf, pt), active: act(pt) },
      days: Object.values(days), plans: by(plans), goods: by(goods), staff: by(staff), refunds: back,
      heat: heat.map((r, i) => r.map((x) => (seen[i] ? Math.round((x / seen[i]) * 10) / 10 : 0))), heatFrom: hf, heatTo: ht,
    };
  }
  /** Рядки для Excel. */
  const rows = (from, to) => money(from, to).sort((a, b) => a.paid_at.localeCompare(b.paid_at)).map((o) => {
    const c = o.client_id ? q('SELECT name, phone FROM clients WHERE id=?').get(o.client_id) : null;
    return { at: T.stamp(new Date(o.paid_at)).replace('T', ' '), id: o.id, kind: o.kind === 'plan' ? 'Абонемент' : 'Бар', title: o.title, client: c ? c.name : '', phone: c ? c.phone : '', how: { cash: 'Готівка', card: 'Термінал', online: 'Онлайн', free: 'Безкоштовно' }[o.paid_how] || '', discount: o.discount, total: o.total, who: nameOf(o.paid_by) };
  });
  return { overview, rows };
}
module.exports = { makeReports };

};
MODS["boss-chat"] = (require, module, exports) => {
'use strict';
const { InlineKeyboard } = require('grammy');
const T = require('./time');
const { money } = require('./instasport');
const { UserError } = require('./errors');

const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const fail = (m) => { throw new UserError(m); };
const PAGE = 8;
const PERIODS = { day: 'Сьогодні', yday: 'Вчора', week: '7 днів', month: 'Цей місяць', last: 'Минулий місяць' };
const ROLE = { owner: 'власник', desk: 'рецепція' };
const askCast = (label) => `Напиши текст розсилки для групи «${label}» у відповідь на це повідомлення`;

/** Керування в чаті: цифри, групи клієнтів, розсилка й доступи. Екрани як у chat.js: { text, kb }. */
function makeBoss(core, office, { broadcast = () => 0 } = {}) {
  const { reports, people, till, team } = office;
  const KB = () => new InlineKeyboard(), drafts = new Map(); // текст розсилки чекає на підтвердження
  const label = (tag) => (tag === 'all' ? 'Усі' : (people.LABELS.find(([k]) => k === tag) || fail('Немає такої групи'))[1]);

  function span(p) {
    const t = core.today(), m = t.slice(0, 7) + '-01';
    return { day: [t, t], yday: [T.addDays(t, -1), T.addDays(t, -1)], week: [T.addDays(t, -6), t], month: [m, t], last: [T.addDays(m, -1).slice(0, 7) + '-01', T.addDays(m, -1)] }[p] || fail('Немає такого періоду');
  }
  const pct = (a, b) => (b ? ` (${a >= b ? '▲' : '▼'} ${Math.abs(Math.round((a / b - 1) * 100))}%)` : '');
  const sum = (list, kind) => list.reduce((n, x) => n + (kind ? x[kind] : 1), 0);
  /** Цифри за період одним повідомленням. */
  function lines(p, whole = p !== 'day') {
    const vs = (a, b) => (whole ? pct(a, b) : '');
    const [from, to] = span(p), r = reports.overview(from, to), n = r.now, sold = sum(r.plans, 'n'), when = from === to ? T.ua(from) : `${T.ua(from)} – ${T.ua(to)}`;
    const out = [`<b>${PERIODS[p]}</b>, ${when}`, '', `💰 Дохід: <b>${money(n.total)}</b>${vs(n.total, r.prev.total)}`];
    if (n.total) out.push(`готівка ${money(n.cash)}, термінал ${money(n.card)}${n.online ? `, онлайн ${money(n.online)}` : ''}`);
    out.push('', `🎫 Абонементи: ${sold} на ${money(n.plan)}`, `🥤 Бар: ${money(n.bar)}`, `🚪 Приходів: ${n.visits}${vs(n.visits, r.prev.visits)}`, `🆕 Нових клієнтів: ${n.fresh}`);
    if (p !== 'day' && p !== 'yday') out.push(`🔁 Продовжили: ${n.renew.ok} з ${n.renew.n}`);
    out.push(`✅ З абонементом зараз: ${people.rows().filter((x) => x.s.includes('active')).length}`);
    if (r.refunds.n) out.push(`↩️ Повернення: ${r.refunds.n} на ${money(r.refunds.sum)}`);
    return { text: out.join('\n'), empty: !n.total && !n.visits && !n.fresh, r };
  }
  const tillLine = () => { const s = till.now(); return s ? `\n\nУ касі ${money(s.must)}, зміну відкрито о ${T.stamp(new Date(s.opened_at)).slice(11)}` : '\n\nЗміна закрита'; };
  const old = () => (core.bridge.backend === 'instasport' ? '\n\n<i>Поки клуб працює в Instasport, тут лише те, що пройшло через нашу систему.</i>' : '');
  function numbers(p = 'day') {
    const kb = KB();
    Object.entries(PERIODS).forEach(([k, l], i) => { kb.text(k === p ? `• ${l} •` : l, `w:n:${k}`); if (i === 1 || i === 2) kb.row(); });
    kb.row().text('Що продавали', `w:d:${p}`).text('Клієнти', 'w:groups').row().text('📣 Розсилка', 'w:cast').text('Останні дії', 'w:log').row().text('🔑 Доступи', 'w:access').text(core.settings.get().summary ? '🔔 Підсумок увечері' : '🔕 Без підсумку', 'w:sum');
    return { text: lines(p).text + (p === 'day' ? tillLine() : '') + old(), kb };
  }
  function detail(p) {
    const { r } = lines(p), top = (title, list, f) => (list.length ? `<b>${title}</b>\n${list.slice(0, 8).map(f).join('\n')}` : '');
    const text = [top('Абонементи', r.plans.filter((x) => x.sum), (x) => `${esc(x.name)}: ${x.n}, ${money(x.sum)}`), top('Бар', r.goods, (x) => `${esc(x.name)}: ${x.n}, ${money(x.sum)}`), top('Хто продавав', r.staff.filter((x) => x.sum), (x) => `${esc(x.name)}: ${money(x.sum)}`)].filter(Boolean).join('\n\n');
    return { text: `<b>${PERIODS[p]}: що продавали</b>\n\n${text || 'Продажів не було'}`, kb: KB().text('‹ Цифри', `w:n:${p}`) };
  }

  // ---------- групи клієнтів ----------
  function groups() {
    const all = people.rows(), kb = KB();
    people.LABELS.forEach(([k, l], i) => { kb.text(`${l}: ${all.filter((x) => x.s.includes(k)).length}`, `w:g:${k}:0`); if (i % 2) kb.row(); });
    return { text: `<b>Клієнти</b>\nУсього: ${all.length}\n\nЗакінчується: лишилось до 7 днів або одне заняття.\nЗникають: є абонемент, але не приходять 14 днів.\nНе продовжили: абонемент закінчився за останні 60 днів.`, kb: kb.row().text('‹ Цифри', 'w:n:day') };
  }
  const state = (m) => (!m ? 'без абонемента' : m.e < core.today() ? `закінчився ${T.ua(m.e)}` : `до ${T.ua(m.e)}${m.l != null ? `, занять ${m.l}` : ''}`);
  function group(tag, pageRaw) {
    const l = label(tag), all = people.rows().filter((x) => x.s.includes(tag)).sort((a, b) => (tag === 'bday' ? a.b - b.b : (a.m ? a.m.e : '').localeCompare(b.m ? b.m.e : ''))), last = Math.max(0, Math.ceil(all.length / PAGE) - 1), page = Math.min(last, Math.max(0, Number(pageRaw) || 0));
    const list = all.slice(page * PAGE, page * PAGE + PAGE), kb = KB();
    list.forEach((x) => kb.text(x.n, x.id ? `a:who:${x.id}` : `a:get:${x.ext}`).row());
    if (page) kb.text('‹', `w:g:${tag}:${page - 1}`);
    if (page < last) kb.text('›', `w:g:${tag}:${page + 1}`);
    return { text: `<b>${l}: ${all.length}</b>${last ? `, сторінка ${page + 1} з ${last + 1}` : ''}\n\n${list.map((x) => `${esc(x.n)}, ${esc(x.p || 'без номера')}\n${tag === 'bday' ? (x.b ? `через ${x.b} дн.` : 'сьогодні 🎉') : state(x.m)}`).join('\n\n') || 'Нікого'}`, kb: kb.row().text('‹ Групи', 'w:groups') };
  }

  // ---------- розсилка ----------
  function cast() {
    const kb = KB(); [['all', 'Усі'], ...people.LABELS].forEach(([k, l], i) => { kb.text(`${l}: ${people.reach(k).length}`, `w:to:${k}`); if (i % 2) kb.row(); });
    return { text: '<b>Розсилка</b>\nКому пишемо? Число показує, скільки людей отримає повідомлення: ті, хто зайшов у бота й не вимкнув сповіщення.', kb: kb.row().text('‹ Цифри', 'w:n:day') };
  }
  const castAsk = (tag) => { if (!people.reach(tag).length) fail('У цій групі поки нікого немає в боті'); return askCast(label(tag)); };
  /** Відповідь на запит тексту → попередній перегляд. */
  function castText(by, ask, raw) {
    const hit = [['all', 'Усі'], ...people.LABELS].find(([, l]) => askCast(l) === ask), text = String(raw || '').trim();
    if (!hit) return null;
    if (!text || text.length > 1000) fail('Напиши текст, до 1000 символів');
    const n = people.reach(hit[0]).length; drafts.set(by, { tag: hit[0], text });
    return { text: `<b>Отримають: ${n}</b>\n\n${esc(text)}`, kb: KB().text(`Надіслати: ${n}`, 'w:send').row().text('Не надсилати', 'w:drop') };
  }
  function send(by) {
    const d = drafts.get(by) || fail('Напиши текст ще раз'), ids = people.reach(d.tag); drafts.delete(by);
    const n = broadcast(ids, d.text);
    team.note(String(by), 'setup', `Розсилка на ${n}: ${d.text.slice(0, 80)}`);
    return { text: `✅ Надсилаємо. Отримають: ${n}`, kb: KB().text('‹ Цифри', 'w:n:day') };
  }

  // ---------- доступи ----------
  function access() {
    const ids = core.staffIds(), rows = ids.map((id) => { const c = core.byTg(id); return `${c ? esc(c.name) : `Telegram ${id}`}: ${ROLE[core.role(id)]}`; }), kb = KB();
    ids.forEach((id) => { const c = core.byTg(id); if (c && c.staff) kb.text(c.name, `w:who:${c.id}`).row(); });
    return { text: `<b>Доступи в боті</b>\n${rows.join('\n')}\n\nЩоб додати людину: вона заходить у бота, ти пишеш сюди останні 4 цифри її номера, відкриваєш картку й тиснеш «🔑 Доступ».\n\nРецепція бачить заявки й клієнтів. Власник бачить ще й гроші, розсилку та доступи.`, kb: kb.text('‹ Цифри', 'w:n:day') };
  }
  function whoAccess(cid) {
    const c = core.client(cid), r = core.role(c.tg_id), kb = KB();
    if (r !== 'desk') kb.text('Зробити рецепцією', `w:role:${cid}:desk`).row();
    if (r !== 'owner') kb.text('Зробити власником', `w:role:${cid}:owner`).row();
    if (r) kb.text('Забрати доступ', `w:role:${cid}:no`).row();
    return { text: `<b>${esc(c.name)}</b>\n${esc(c.phone || 'без номера')}\nЗараз: ${ROLE[r] || 'клієнт, без доступу'}\n\nВласник бачить усі гроші та може давати доступ іншим.`, kb: kb.text('‹ Доступи', 'w:access') };
  }
  function give(by, cid, to) {
    const c = core.setRole(by, cid, to), r = core.role(c.tg_id);
    team.note(String(by), 'setup', `Доступ у боті: ${c.name}, ${ROLE[r] || 'забрано'}`, { cid });
    return { text: `✅ ${esc(c.name)}: ${ROLE[r] || 'доступ забрано'}`, kb: KB().text('‹ Доступи', 'w:access'), tell: { id: c.tg_id, text: r ? `Тобі відкрили доступ: ${ROLE[r]}. Натисни /start, щоб побачити нове меню.` : 'Робочий доступ у боті закрито. Натисни /start, щоб оновити меню.' } };
  }
  const log = () => ({ text: `<b>Останні дії</b>\n\n${team.journal({ limit: 12 }).map((j) => `${T.ua(T.dayOf(j.at)).slice(0, 5)} ${T.stamp(new Date(j.at)).slice(11)} ${esc(j.who)}\n${esc(j.text)}${j.amount == null ? '' : `, ${money(j.amount)}`}`).join('\n\n') || 'Поки нічого'}`, kb: KB().text('‹ Цифри', 'w:n:day') });

  function press(data, by) {
    const [, a, x, y] = data.split(':');
    switch (a) {
      case 'n': return numbers(x);
      case 'd': return detail(x);
      case 'groups': return groups();
      case 'g': return group(x, y);
      case 'cast': return cast();
      case 'send': return send(by);
      case 'drop': drafts.delete(by); return { text: 'Розсилку не надіслано', kb: KB().text('‹ Цифри', 'w:n:day') };
      case 'access': return access();
      case 'who': return whoAccess(Number(x));
      case 'role': return give(by, Number(x), y);
      case 'log': return log();
      case 'sum': core.settings.set({ summary: !core.settings.get().summary }); return numbers('day');
      default: return null;
    }
  }
  /** Підсумок дня: раз на день після закриття залу, якщо того дня щось було. */
  function evening(once) {
    const now = T.stamp(core.now()), t = now.slice(0, 10), g = core.settings.get(), wd = new Date(t + 'T00:00:00Z').getUTCDay(), end = (wd % 6 ? g.weekday : g.weekend).split('-')[1], at = end >= '23:30' ? '23:30' : end;
    if (!g.summary || now.slice(11) < at) return null;
    const d = lines('day', true);
    if (d.empty || !once(`sum:${t}`)) return null;
    return { ids: core.staffIds('owner'), text: d.text.replace(/<\/?b>/g, '').replace('Сьогодні', 'Підсумок дня') };
  }
  return { numbers, press, castAsk, castText, evening };
}
module.exports = { makeBoss };

};
'use strict';
/* Сервер демо всередині сторінки: відповідає на ті самі запити, що й справжній. */
self.L9 = (() => {
  let desk = null, ready = null, clock = () => new Date(); const KEY = 'l9-demo-who';
  const kept = { get: () => { try { return sessionStorage.getItem(KEY); } catch { return null; } }, set: (v) => { try { if (v) sessionStorage.setItem(KEY, v); else sessionStorage.removeItem(KEY); } catch { /* вхід просто не запам'ятається */ } } };
  let token = '';
  async function start() {
    const SQL = await initSqlJs();
    NODE['better-sqlite3'] = makeDatabase(SQL);
    const demo = load('demo-kit').makeDemo({ now: () => new Date(), defaults: DEFAULTS, web: true });
    desk = demo.desk; clock = demo.clock; setInterval(() => { try { demo.tick(); } catch (e) { console.error(e); } }, 60000);
    const id = Number(kept.get()); if (id && desk.team.faces().some((x) => x.id === id)) token = desk.team.open(id);
  }
  return async (raw, b = {}) => {
    await (ready = ready || start());
    const name = raw.split('?')[0], me = desk.team.who(token), stop = (m) => { const e = new Error(m); e.user = true; throw e; };
    b = JSON.parse(JSON.stringify(b));
    if (['import', 'photo', 'goods'].includes(name)) stop('У цьому демо файли не завантажуються. На робочому сайті це працює');
    try {
      let out;
      if (name === 'hello') out = { me: me && { id: me.id, name: me.name, role: me.role }, team: desk.team.faces(), first: false, local: true, demo: true, now: clock().getTime() };
      else if (name === 'login') { token = desk.team.login(Number(b.id), b.pin); kept.set(String(b.id)); out = true; }
      else if (name === 'logout') { desk.team.logout(token); token = ''; kept.set(''); out = true; }
      else if (!me && !name.startsWith('phone/')) stop('Увійди ще раз');
      else out = await desk.run(name, b, me);
      return out === undefined ? null : JSON.parse(JSON.stringify(out));
    } catch (e) {
      if (e.user || e instanceof load('errors').UserError) throw e;
      console.error(e); throw new Error('Щось пішло не так. Спробуй ще раз');
    }
  };
})();
