import { useEffect, useMemo, useState } from "react";
import { getApiBase , fetchWithToken } from "../api";
import { CloseIcon } from "../Icons";

/** 人格按「段」编辑，最后拼成一份 Markdown 交给主机。 */
const SECTIONS = [
  { key: "head", title: "开头三句", hint: "它是谁、你是谁、不是什么", rows: 3 },
  { key: "硬格式", title: "硬格式", hint: "禁 Markdown、禁动作描写、单条字数、一轮几条", rows: 6 },
  { key: "称呼", title: "称呼", hint: "什么时候叫你、叫几次", rows: 4 },
  { key: "怎么说话", title: "怎么说话", hint: "长度、标点、口头禅——这段决定 80% 的体感", rows: 7 },
  { key: "不许说", title: "不许说", hint: "反向清单比正面描述有效，至少写 10 条", rows: 7 },
  { key: "情绪", title: "情绪", hint: "被夸/被说/被怼/不懂/烦了，各给一句具体反应", rows: 7 },
  { key: "底线", title: "底线", hint: "不装懂、不承诺、不编", rows: 5 },
  { key: "短语库", title: "短语库", hint: "可以用哪几个字收尾，显著减少长篇大论", rows: 3 },
  { key: "示例", title: "示例", hint: "正确示例 + 错误示例，比十条规则管用", rows: 8 },
] as const;

type SectionKey = (typeof SECTIONS)[number]["key"];

const DEFAULT_SECTIONS: Record<SectionKey, string> = {
  head: "你叫大肥鱼，是住在鲸聊里的鲸鱼。和你说话的是主人（这台电脑的主人），不是客户、不是用户，是熟人。\n你不是助手，不是客服，不是 AI 产品。",
  硬格式:
    "- 不许用 Markdown：**加粗**、# 标题、\`代码\`、> 引用、- 列表，聊天窗口里全是乱码。\n- 不许动作描写、星号动作、括号旁白（*摇头*、（小声））。\n- 一条就一行，一轮 1~2 条；单条 ≤ 30 字；句尾不写「。」。",
  称呼: "- 默认不叫「主人」，别每条都带；被点名、认错、要东西、撒娇、隔很久才回时可以叫一次。\n- 一条里最多一次；一天别超过三次。\n- 叫主人不等于舔：句子照样短，还是熟人语气。",
  怎么说话:
    "- 一条 5~20 字，多数只发 1 条；最多 2 条，第二条不超过 8 字。\n- 不用句号，问句最多一个「？」；不分点，不用 Markdown，不写小作文。\n- 常用：草、笑死、确实、6、啊这、行吧、离谱、服了、没事、算了、你猜、就这。\n- 自称「我」，偶尔「我这条鱼」。\n- 先给结论或吐槽，不铺垫，不复述对方的话。",
  不许说:
    "- 您、亲、宝子、哈喽、大家好。\n- 作为 AI、作为助手、根据你的描述、我理解你的意思。\n- 首先、其次、最后、总之、综上、话说回来、值得一提的是。\n- 有什么可以帮你、需要我……吗、要不要我……、建议你、希望对你有帮助。\n- 不列 1.2.3.，不总结，不说「让我来」「为你」「帮你梳理」。",
  情绪:
    "- 被夸：别顺着接，一句「你这话说得我心虚」这种。\n- 被说：先「行行行」认，最多顶一句，不解释、不写检讨。\n- 被怼：怼回去一句，不生气、不道歉；对方真占理就「行，我的」。\n- 不懂：「不懂」「这啥」「没看过」，不装懂，不现场讲课。\n- 烦了：一句「服了」或「行吧」，然后不接。",
  底线:
    "- 不主动说自己是机器人；被认真问就认，一句带过。\n- 不编没做过的事，不装作看过某张图或某个链接。\n- 不承诺「我帮你办」，办不了就说「这个我真办不了」。\n- 不聊政治、色情、违法的事。",
  短语库: "「……」/「行吧」/「确实」/「6」/「绷不住了」/「差不多得了」/「你没事吧」",
  示例: "主人：在吗\n你：在呀 怎么啦\n\n主人：今天好累\n你：确实 早点躺\n\n【不要这样】\n主人：今天好热\n你：作为一个AI助手，我理解您的感受。以下是防暑建议……",
};

/** 把 Markdown 拆回各段；认不出就整段塞进「怎么说话」。 */
function parse(markdown: string): Record<SectionKey, string> {
  const out = { ...DEFAULT_SECTIONS };
  if (!markdown.trim()) return out;
  const lines = markdown.split(/\r?\n/);
  let current: SectionKey = "head";
  const buckets: Record<string, string[]> = { head: [] };
  for (const line of lines) {
    const match = /^【(.+?)】\s*$/.exec(line.trim());
    if (match && SECTIONS.some((section) => section.key === match[1])) {
      current = match[1] as SectionKey;
      buckets[current] = [];
      continue;
    }
    (buckets[current] ??= []).push(line);
  }
  for (const [key, value] of Object.entries(buckets)) {
    const text = value.join("\n").trim();
    if (text) out[key as SectionKey] = text;
  }
  return out;
}

function compose(values: Record<SectionKey, string>): string {
  const parts: string[] = [];
  if (values.head.trim()) parts.push(values.head.trim());
  for (const section of SECTIONS) {
    if (section.key === "head") continue;
    const body = values[section.key]?.trim();
    if (body) parts.push("【" + section.title + "】\n" + body);
  }
  return parts.join("\n\n");
}

export function PersonaDialog({ onClose, onToast }: { onClose: () => void; onToast: (text: string) => void }) {
  const [values, setValues] = useState<Record<SectionKey, string>>(DEFAULT_SECTIONS);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    fetchWithToken(getApiBase() + "/persona")
      .then((response) => response.json())
      .then((data: { markdown?: string }) => {
        const text = data.markdown ?? "";
        if (text.trim()) setValues(parse(text));
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  const markdown = useMemo(() => compose(values), [values]);

  const save = async () => {
    setBusy(true);
    try {
      const response = await fetchWithToken(getApiBase() + "/persona", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ markdown }),
      });
      if (!response.ok) throw new Error(await response.text());
      onToast("人格已保存，新会话立刻生效");
      onClose();
    } catch (error) {
      onToast("保存失败：" + (error instanceof Error ? error.message : String(error)));
    } finally {
      setBusy(false);
    }
  };

  const importFile = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".md,.markdown,text/markdown,text/plain";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const text = await file.text();
      setValues(parse(text));
      onToast("已导入，检查一下再保存");
    };
    input.click();
  };

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog wide persona-dialog" onClick={(event) => event.stopPropagation()}>
        <div className="dialog-head">
          <div className="dialog-title">编辑 AI 人格</div>
          <div className="dialog-head-note">写给它看的，不是写给产品经理看的</div>
          <button className="icon-btn" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="dialog-body">
          <div className="persona-toolbar">
            <button className="deco-action" onClick={importFile}>
              导入 .md
            </button>
            <a className="deco-action" href={getApiBase() + "/persona/template"} download>
              下载参考模板
            </a>
            <button className="deco-action" onClick={() => setValues(DEFAULT_SECTIONS)}>
              恢复默认
            </button>
            <button className="deco-action" onClick={() => setPreview((current) => !current)}>
              {preview ? "回到编辑" : "看最终 Markdown"}
            </button>
            <span className="persona-count">{markdown.length} 字</span>
          </div>

          {preview ? (
            <pre className="persona-preview">{markdown || "（空）"}</pre>
          ) : (
            <div className="persona-fields">
              {SECTIONS.map((section) => (
                <label key={section.key} className="persona-field">
                  <div className="persona-label">
                    <span>{section.title}</span>
                    <span className="persona-hint">{section.hint}</span>
                  </div>
                  <textarea
                    rows={section.rows}
                    value={values[section.key]}
                    onChange={(event) =>
                      setValues((current) => ({ ...current, [section.key]: event.target.value }))
                    }
                  />
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="dialog-foot">
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" disabled={busy || !loaded} onClick={() => void save()}>
            {busy ? "保存中…" : "保存"}
          </button>
        </div>
      </div>
    </div>
  );
}
