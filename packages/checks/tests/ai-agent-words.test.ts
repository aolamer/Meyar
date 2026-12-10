import { describe, expect, it } from "vitest";
import { renderAdvisoryInner } from "../src/ai/findings.js";
import {
  AGENT_DROPPED,
  AGENT_LABEL_SUFFIX,
  AGENT_NOTHING_SENT,
  AGENT_WHERE,
  AI_LABEL,
  NOT_LISTED,
  PICTURES_READ,
} from "../src/ai/text.js";
import {
  type DisclosureFile,
  type FindingsFile,
  parseDisclosureFile,
  parseFindingsFile,
} from "../src/report/ai-files.js";

/*
 * The words of the agent route in the report (contracts/agent-route.md sections 5 and 6): the block says
 * "read by", never "sent to", states that Meyar sent nothing, and leaves the two HTTP routes untouched.
 */

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);

function agentFindings(name = "claude-code", where: "local" | "hosted" = "hosted"): FindingsFile {
  return {
    version: "1.1",
    model: { interface: "agent", name, where },
    label: AI_LABEL,
    findings: [],
    reportedNothing: [],
    dismissedLeftOut: 0,
  };
}

function agentDisclosure(
  agent: DisclosureFile["agent"],
  name = "claude-code",
  where: "local" | "hosted" = "hosted",
): DisclosureFile {
  return {
    version: "1.1",
    layerVersion: "0.1.0",
    askedAt: "2026-12-08T04:30:00.000Z",
    model: { interface: "agent", name, where, host: "agent (declared)" },
    sent: { count: 8, bytes: 12345, files: [{ file: "evidence/screen-1.jpg", sha256: HASH_A }] },
    notSent: [{ file: "evidence/screen-2.jpg", why: "contact_typed" }],
    capReached: null,
    answersUnusable: 0,
    instructionsSha256: HASH_B,
    ...(agent === undefined ? {} : { agent }),
  };
}

const NO_DROPS = {
  meyarSentNothing: true,
  readCheckedByMeyar: false,
  listed: 8,
  answered: 8,
  answersNotOnList: 0,
  answersForLeftOutPictures: 0,
  answersDuplicate: 0,
  answersChangedPicture: 0,
} as const;

const CHAT_FINDINGS: FindingsFile = {
  version: "1.0",
  model: { interface: "chat", name: "llava:13b", where: "local" },
  label: AI_LABEL,
  findings: [],
  reportedNothing: [],
  dismissedLeftOut: 0,
};

const CHAT_DISCLOSURE: DisclosureFile = {
  version: "1.0",
  layerVersion: "0.1.0",
  askedAt: "2026-12-08T04:30:00.000Z",
  model: { interface: "chat", name: "llava:13b", where: "local", host: "127.0.0.1:11434" },
  sent: { count: 2, bytes: 3500, files: [{ file: "evidence/screen-1.jpg", sha256: HASH_A }] },
  notSent: [{ file: "evidence/screen-2.jpg", why: "too_large" }],
  capReached: null,
  answersUnusable: 0,
  instructionsSha256: HASH_B,
};

describe("the agent route's words in the report", () => {
  it("builds a findings file and a disclosure that both parse", () => {
    expect(parseFindingsFile(JSON.stringify(agentFindings()))).not.toBeNull();
    expect(parseDisclosureFile(JSON.stringify(agentDisclosure(NO_DROPS)))).not.toBeNull();
  });

  it("says who read the pictures and that Meyar sent nothing, in Arabic and in English", () => {
    const inner = renderAdvisoryInner(agentFindings(), agentDisclosure(NO_DROPS));
    expect(inner).toContain(
      'Read by an agent, declared as <bdi dir="ltr">claude-code</bdi> (elsewhere).',
    );
    expect(inner).toContain('قرأها وكيل برمجي أعلن أنه <bdi dir="ltr">claude-code</bdi>');
    expect(inner).toContain(AGENT_NOTHING_SENT.en);
    expect(inner).toContain(AGENT_NOTHING_SENT.ar);
    expect(inner).toContain(PICTURES_READ(8).en);
    expect(inner).toContain(PICTURES_READ(8).ar);
    expect(inner).toContain(NOT_LISTED(1).en);
    expect(inner).toContain(NOT_LISTED(1).ar);
    expect(inner).toContain(AGENT_LABEL_SUFFIX.en);
    expect(inner).toContain(AGENT_LABEL_SUFFIX.ar);
    expect(inner).toContain(`${AGENT_WHERE("hosted").en}`);
    expect(inner).toContain(`${AGENT_WHERE("hosted").ar}`);
  });

  it("keeps the label of FR-011 and adds the agent suffix after it, with a space", () => {
    const inner = renderAdvisoryInner(agentFindings(), agentDisclosure(NO_DROPS));
    const label = `<p class="ai-label"><span data-l="ar" lang="ar">${AI_LABEL.ar}</span><span data-l="en" lang="en">${AI_LABEL.en}</span> <span data-l="ar" lang="ar">${AGENT_LABEL_SUFFIX.ar}</span><span data-l="en" lang="en">${AGENT_LABEL_SUFFIX.en}</span></p>`;
    expect(inner).toContain(label);
  });

  it("never says a picture was sent, in any form", () => {
    const inner = renderAdvisoryInner(agentFindings(), agentDisclosure(NO_DROPS));
    expect(inner).not.toContain("Pictures sent");
    expect(inner).not.toContain("sent to");
    expect(inner).not.toContain("the model saw");
    expect(inner).not.toContain("Pictures not sent");
  });

  it("shows where the reading happened, as the developer declared it", () => {
    const local = renderAdvisoryInner(
      agentFindings("claude-code", "local"),
      agentDisclosure(NO_DROPS, "claude-code", "local"),
    );
    expect(local).toContain(`(${AGENT_WHERE("local").en}).`);
    expect(local).toContain(`(${AGENT_WHERE("local").ar}).`);
    expect(local).not.toContain(`(${AGENT_WHERE("hosted").en})`);
    const hosted = renderAdvisoryInner(agentFindings(), agentDisclosure(NO_DROPS));
    expect(hosted).toContain(`(${AGENT_WHERE("hosted").en}).`);
    expect(hosted).not.toContain(`(${AGENT_WHERE("local").en})`);
  });

  it("counts the dropped answers only when their sum is above zero", () => {
    const quiet = renderAdvisoryInner(agentFindings(), agentDisclosure(NO_DROPS));
    expect(quiet).not.toContain("answer(s) dropped");
    expect(quiet).not.toContain("إجابة أُسقطت");
    const drops = renderAdvisoryInner(
      agentFindings(),
      agentDisclosure({
        ...NO_DROPS,
        answered: 5,
        answersNotOnList: 1,
        answersForLeftOutPictures: 0,
        answersDuplicate: 2,
        answersChangedPicture: 0,
      }),
    );
    expect(drops).toContain(AGENT_DROPPED(3).en);
    expect(drops).toContain(AGENT_DROPPED(3).ar);
    const changed = renderAdvisoryInner(
      agentFindings(),
      agentDisclosure({
        ...NO_DROPS,
        answersNotOnList: 0,
        answersForLeftOutPictures: 0,
        answersDuplicate: 0,
        answersChangedPicture: 4,
      }),
    );
    expect(changed).toContain(AGENT_DROPPED(4).en);
  });

  it("puts a hostile declared name on the page as text: escaped, inside its own bdi", () => {
    const hostile = '<script>alert(1)</script><img src=x onerror="steal()">';
    const inner = renderAdvisoryInner(agentFindings(hostile), agentDisclosure(NO_DROPS, hostile));
    expect(inner).not.toContain("<script>");
    expect(inner).not.toContain("<img src=x");
    expect(inner).toContain(
      '<bdi dir="ltr">&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=&quot;steal()&quot;&gt;</bdi>',
    );
  });

  it("renders a chat run byte for byte as the HTTP routes always have", () => {
    expect(parseFindingsFile(JSON.stringify(CHAT_FINDINGS))).not.toBeNull();
    expect(parseDisclosureFile(JSON.stringify(CHAT_DISCLOSURE))).not.toBeNull();
    const expected = `<section id="advisory">
<h2><span data-l="ar" lang="ar">ملاحظات الذكاء الاصطناعي (استشارية)</span><span data-l="en" lang="en">Advisory AI findings</span></h2>
<p class="ai-label"><span data-l="ar" lang="ar">رأي من الذكاء الاصطناعي، للاستئناس فقط، وقد يخطئ وقد يختلف في المرة القادمة</span><span data-l="en" lang="en">Advisory AI opinion: may be wrong and may differ next time</span></p>
<p><span data-l="ar" lang="ar">قرأ الصور <bdi dir="ltr">llava:13b</bdi> (واجهة <code dir="ltr">chat</code>)، يعمل على هذا الجهاز، على <bdi dir="ltr">127.0.0.1:11434</bdi>.</span><span data-l="en" lang="en">Read by <bdi dir="ltr">llava:13b</bdi> (<code dir="ltr">chat</code> interface), ran on this machine, at <bdi dir="ltr">127.0.0.1:11434</bdi>.</span></p>
<p><span data-l="ar" lang="ar">عدد الصور المرسلة إلى النموذج: 2</span><span data-l="en" lang="en">Pictures sent to the model: 2</span></p>
<p><span data-l="ar" lang="ar">صور لم تُرسل: 1</span><span data-l="en" lang="en">Pictures not sent: 1</span></p>
<p><span data-l="ar" lang="ar">الصور موجودة في مجلد الأدلة بجانب هذا الملف.</span><span data-l="en" lang="en">The pictures are in the evidence folder beside this file.</span></p>
</section>`;
    expect(renderAdvisoryInner(CHAT_FINDINGS, CHAT_DISCLOSURE)).toBe(expected);
  });
});
