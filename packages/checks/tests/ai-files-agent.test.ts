import { describe, expect, it } from "vitest";
import { buildDisclosure, type DisclosureInput } from "../src/ai/disclosure.js";
import {
  parseAnswersFile,
  parseDisclosureFile,
  parseFindingsFile,
  parseWorklistFile,
} from "../src/report/ai-files.js";

const HASH = "a".repeat(64);

/** A worklist of the contract's shape (contracts/agent-route.md section 2); each test changes one field. */
function worklist(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: "1.0",
    layerVersion: "0.2.0",
    preparedAt: "2026-12-08T04:30:00.000Z",
    model: { interface: "agent", name: "claude-code", where: "hosted" },
    instructions: { text: "Report what is wrong.", sha256: HASH },
    answerSchema: { type: "object" },
    pictures: [{ file: "evidence/screen-1.jpg", sha256: HASH, bytes: 12345 }],
    notListed: [{ file: "evidence/screen-2.jpg", why: "contact_typed" }],
    capReached: null,
    ...extra,
  };
}

/** An answers file of the contract's shape (contracts/agent-route.md section 3); untrusted by design. */
function answers(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: "1.0",
    answers: [{ file: "evidence/screen-1.jpg", answer: { nothing_wrong: false, findings: [] } }],
    ...extra,
  };
}

/** A disclosure of the old shape, before the agent route; each test changes one field. */
function disclosureV1(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: "1.0",
    layerVersion: "0.2.0",
    askedAt: "2026-12-07T06:02:11.000Z",
    model: { interface: "chat", name: "llava:13b", where: "local", host: "127.0.0.1:11434" },
    sent: { count: 0, bytes: 0, files: [] },
    notSent: [],
    capReached: null,
    answersUnusable: 0,
    instructionsSha256: HASH,
    ...extra,
  };
}

/** A findings file of the old shape, before the agent route; each test changes one field. */
function findingsV1(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: "1.0",
    model: { interface: "chat", name: "llava:13b", where: "local" },
    label: { ar: "رأي", en: "opinion" },
    findings: [],
    reportedNothing: [],
    dismissedLeftOut: 0,
    ...extra,
  };
}

function agentCounts(): NonNullable<DisclosureInput["agent"]> {
  return {
    meyarSentNothing: true,
    readCheckedByMeyar: false,
    listed: 8,
    answered: 7,
    answersNotOnList: 1,
    answersForLeftOutPictures: 0,
    answersDuplicate: 0,
    answersChangedPicture: 0,
  };
}

describe("the worklist file schema", () => {
  it("parses the contract's shape", () => {
    const parsed = parseWorklistFile(JSON.stringify(worklist()));
    expect(parsed).not.toBeNull();
    expect(parsed?.pictures[0]).toEqual({
      file: "evidence/screen-1.jpg",
      sha256: HASH,
      bytes: 12345,
    });
    expect(parsed?.notListed[0]?.why).toBe("contact_typed");
    expect(parsed?.capReached).toBeNull();
  });

  it("accepts every listed reason for a picture left out, and the images cap", () => {
    for (const why of ["contact_typed", "too_large", "cap", "unreadable"]) {
      const file = worklist({ notListed: [{ file: "evidence/screen-2.jpg", why }] });
      expect(parseWorklistFile(JSON.stringify(file))).not.toBeNull();
    }
    expect(parseWorklistFile(JSON.stringify(worklist({ capReached: "images" })))).not.toBeNull();
  });

  it("takes anything as answerSchema: the importer never uses it", () => {
    expect(parseWorklistFile(JSON.stringify(worklist({ answerSchema: 42 })))).not.toBeNull();
    expect(parseWorklistFile(JSON.stringify(worklist({ answerSchema: null })))).not.toBeNull();
  });

  it("rejects a wrong version, a model that is not an agent, and a cap word that is not images", () => {
    expect(parseWorklistFile(JSON.stringify(worklist({ version: "1.1" })))).toBeNull();
    expect(
      parseWorklistFile(
        JSON.stringify(worklist({ model: { interface: "chat", name: "m", where: "local" } })),
      ),
    ).toBeNull();
    expect(parseWorklistFile(JSON.stringify(worklist({ capReached: "quota" })))).toBeNull();
  });

  it("rejects a picture outside evidence, or a reason outside the list", () => {
    expect(
      parseWorklistFile(
        JSON.stringify(
          worklist({ pictures: [{ file: "other/screen-1.jpg", sha256: HASH, bytes: 1 }] }),
        ),
      ),
    ).toBeNull();
    expect(
      parseWorklistFile(
        JSON.stringify(
          worklist({ pictures: [{ file: "evidence/../secret.jpg", sha256: HASH, bytes: 1 }] }),
        ),
      ),
    ).toBeNull();
    expect(
      parseWorklistFile(
        JSON.stringify(
          worklist({ notListed: [{ file: "evidence/screen-2.jpg", why: "dismissed" }] }),
        ),
      ),
    ).toBeNull();
  });
});

describe("the answers file schema", () => {
  it("parses the contract's shape, with any JSON as an answer", () => {
    const parsed = parseAnswersFile(JSON.stringify(answers()));
    expect(parsed?.answers[0]?.file).toBe("evidence/screen-1.jpg");
    expect(parsed?.answers[0]?.answer).toEqual({ nothing_wrong: false, findings: [] });
    const odd = answers({ answers: [{ file: "evidence/screen-1.jpg", answer: "not an object" }] });
    expect(parseAnswersFile(JSON.stringify(odd))).not.toBeNull();
  });

  it("rejects a wrong version, and keeps a name outside evidence for the importer to count and drop", () => {
    expect(parseAnswersFile(JSON.stringify(answers({ version: "1.1" })))).toBeNull();
    const outside = parseAnswersFile(
      JSON.stringify(answers({ answers: [{ file: "../../etc/passwd", answer: {} }] })),
    );
    expect(outside?.answers[0]?.file).toBe("../../etc/passwd");
    expect(parseAnswersFile("{}")).toBeNull();
  });
});

describe("the disclosure version and agent block", () => {
  it("still parses an old 1.0 disclosure of the HTTP routes", () => {
    const parsed = parseDisclosureFile(JSON.stringify(disclosureV1()));
    expect(parsed).not.toBeNull();
    expect(parsed?.version).toBe("1.0");
  });

  it("accepts version 1.1 with the agent block exactly when the interface is agent", () => {
    const agent = disclosureV1({
      version: "1.1",
      model: { interface: "agent", name: "claude-code", where: "hosted", host: "agent (declared)" },
      agent: agentCounts(),
    });
    const parsed = parseDisclosureFile(JSON.stringify(agent));
    expect(parsed?.version).toBe("1.1");
    expect(parsed?.agent).toEqual(agentCounts());
  });

  it("refuses an agent interface with version 1.0", () => {
    const file = disclosureV1({
      model: { interface: "agent", name: "claude-code", where: "hosted", host: "agent (declared)" },
      agent: agentCounts(),
    });
    expect(parseDisclosureFile(JSON.stringify(file))).toBeNull();
  });

  it("refuses the agent block when the interface is not agent, and its absence when it is", () => {
    expect(parseDisclosureFile(JSON.stringify(disclosureV1({ agent: agentCounts() })))).toBeNull();
    expect(
      parseDisclosureFile(
        JSON.stringify(
          disclosureV1({
            version: "1.1",
            model: {
              interface: "agent",
              name: "claude-code",
              where: "hosted",
              host: "agent (declared)",
            },
          }),
        ),
      ),
    ).toBeNull();
  });

  it("holds the agent block to its fixed booleans and whole-number counts", () => {
    const base = {
      version: "1.1",
      model: { interface: "agent", name: "claude-code", where: "hosted", host: "agent (declared)" },
    };
    const bad = (agent: Record<string, unknown>): string =>
      JSON.stringify(disclosureV1({ ...base, agent }));
    expect(parseDisclosureFile(bad({ ...agentCounts(), meyarSentNothing: false }))).toBeNull();
    expect(parseDisclosureFile(bad({ ...agentCounts(), readCheckedByMeyar: true }))).toBeNull();
    expect(parseDisclosureFile(bad({ ...agentCounts(), answered: -1 }))).toBeNull();
    expect(parseDisclosureFile(bad({ ...agentCounts(), listed: 1.5 }))).toBeNull();
    expect(parseDisclosureFile(bad({ answered: 7 }))).toBeNull();
  });
});

describe("the findings file version", () => {
  it("still parses an old 1.0 findings file", () => {
    expect(parseFindingsFile(JSON.stringify(findingsV1()))).not.toBeNull();
  });

  it("accepts 1.1 with an agent model, and refuses agent with 1.0", () => {
    const agent = findingsV1({
      version: "1.1",
      model: { interface: "agent", name: "claude-code", where: "hosted" },
    });
    expect(parseFindingsFile(JSON.stringify(agent))).not.toBeNull();
    const oldAgent = findingsV1({
      model: { interface: "agent", name: "claude-code", where: "hosted" },
    });
    expect(parseFindingsFile(JSON.stringify(oldAgent))).toBeNull();
  });
});

describe("buildDisclosure for the agent route", () => {
  function agentInput(
    overrides: Partial<DisclosureInput> = {},
    counts: DisclosureInput["agent"] = agentCounts(),
  ): DisclosureInput {
    return {
      settings: { interface: "agent", model: "claude-code", where: "hosted", baseUrl: null },
      layerVersion: "0.2.0",
      askedAt: "2026-12-08T04:30:00.000Z",
      sent: [{ file: "evidence/screen-1.jpg", sha256: HASH, bytes: 1000 }],
      notSent: [{ file: "evidence/screen-2.jpg", why: "too_large" }],
      capReached: null,
      answersUnusable: 0,
      instructionsSha256: HASH,
      agent: counts,
      ...overrides,
    };
  }

  it("writes version 1.1, the fixed host text and the agent block, and the schema reads it back", () => {
    const file = buildDisclosure(agentInput());
    expect(file.version).toBe("1.1");
    expect(file.model).toEqual({
      interface: "agent",
      name: "claude-code",
      where: "hosted",
      host: "agent (declared)",
    });
    expect(file.agent).toEqual(agentCounts());
    expect(parseDisclosureFile(JSON.stringify(file))).not.toBeNull();
  });

  it("keeps the HTTP routes byte for byte: version 1.0, hostOf's host, and no agent key", () => {
    const chat = buildDisclosure({
      settings: {
        interface: "chat",
        model: "llava:13b",
        where: "local",
        baseUrl: "http://127.0.0.1:11434/v1",
      },
      layerVersion: "0.2.0",
      askedAt: "2026-12-08T04:30:00.000Z",
      sent: [],
      notSent: [],
      capReached: null,
      answersUnusable: 0,
      instructionsSha256: HASH,
    });
    expect(chat.version).toBe("1.0");
    expect(chat.model.host).toBe("127.0.0.1:11434");
    expect(Object.keys(chat)).not.toContain("agent");
    expect(chat).toEqual(JSON.parse(JSON.stringify(chat)));
    expect(parseDisclosureFile(JSON.stringify(chat))).not.toBeNull();
  });
});
