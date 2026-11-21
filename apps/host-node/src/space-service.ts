import type { MessageStore } from './store.js';
import type { WireFrame } from '@whale/protocol';

export interface SpaceDeps {
  store: MessageStore;
  send: (frame: WireFrame) => void;
  deleteConversation: (id: string) => Promise<void>;
  pushConversations: () => Promise<void>;
}

/** 手机端「空间」的全部读写：一条 space 帧进来，按 op 分发。 */
  export async function handleSpace(deps: SpaceDeps, op: string, payload: Record<string, unknown>): Promise<void> {
    const text = (value: unknown) => (typeof value === "string" ? value : "");
    const reply = (data: Record<string, unknown>) => deps.send({ type: "space", op, payload: data });
    try {
      switch (op) {
        case "list":
          reply({
            moments: deps.store.listMoments(60),
            photos: deps.store.listPhotos(""),
            notes: deps.store.listGuestbook(100),
            visits: deps.store.listVisits(8),
          });
          return;
        case "visit.add":
          deps.store.recordVisit(text(payload.visitor) || "pc");
          reply({ visits: deps.store.listVisits(8) });
          return;
        case "conversation.delete": {
          const id = text(payload.id);
          if (id && id !== "chat") {
            await deps.deleteConversation(id);
            await deps.pushConversations();
          }
          reply({ ok: true });
          return;
        }
        case "moment.add": {
          const moment = deps.store.addMoment({
            author: text(payload.author) === "dsh" ? "dsh" : "pc",
            text: text(payload.text),
            images: Array.isArray(payload.images) ? (payload.images as string[]) : [],
          });
          reply({ moment });
          return;
        }
        case "moment.repost": {
          const origin = deps.store.listMoments(200).find((item) => item.id === text(payload.id));
          if (!origin) {
            reply({ moments: deps.store.listMoments(60) });
            return;
          }
          const note = text(payload.text);
          const excerpt = origin.text.length > 40 ? origin.text.slice(0, 40) + "…" : origin.text;
          const moment = deps.store.addMoment({
            author: "pc",
            text: (note ? note + "\n" : "") + "转发自" + (origin.author === "dsh" ? "大肥鱼" : "我") + "：" + excerpt,
            images: origin.images,
          });
          reply({ moment, moments: deps.store.listMoments(60) });
          return;
        }
        case "moment.like":
          deps.store.toggleLike(text(payload.id), "pc");
          reply({ moments: deps.store.listMoments(60) });
          return;
        case "moment.comment":
          deps.store.addComment(text(payload.id), "pc", text(payload.text));
          reply({ moments: deps.store.listMoments(60) });
          return;
        case "moment.comment.delete": {
          const comment = deps.store.findComment(text(payload.id));
          if (!comment || comment.author !== "pc") {
            reply({ moments: deps.store.listMoments(60) });
            return;
          }
          deps.store.deleteComment(comment.id);
          reply({ moments: deps.store.listMoments(60) });
          return;
        }
        case "moment.delete":
          deps.store.deleteMoment(text(payload.id));
          reply({ moments: deps.store.listMoments(60) });
          return;
        case "photo.add": {
          const photo = deps.store.addPhoto({
            mediaId: text(payload.mediaId),
            caption: text(payload.caption),
            album: text(payload.album) || "默认",
          });
          reply({ photo });
          return;
        }
        case "photo.delete":
          deps.store.deletePhoto(text(payload.id));
          reply({ photos: deps.store.listPhotos("") });
          return;
        case "note.add": {
          const note = deps.store.addGuestbookNote("pc", text(payload.text));
          reply({ note });
          return;
        }
        case "note.delete":
          deps.store.deleteGuestbookNote(text(payload.id));
          reply({ notes: deps.store.listGuestbook(100) });
          return;
        default:
          reply({ error: "unknown op" });
      }
    } catch (error) {
      reply({ error: String(error) });
    }
  }
