import { describe, expect, it } from "vitest";
import { stripMarkdownToPlainText } from "../utils/markdown-plain.ts";
import { stabilizeStreamingMarkdown } from "../utils/markdown-stream.ts";

describe("stabilizeStreamingMarkdown", () => {
  it("passes complete valid markdown through unchanged", () => {
    const completeSamples = [
      "",
      "Plain paragraph with no formatting.",
      "This has **bold**, *italic*, ***both***, and ~~strike~~.",
      "Use `npm run test` and ``foo`bar`` for verification.",
      "### Section Heading\n- **Item 1:** value\n- *Item 2:* value",
      "* Bullet one\n* Bullet two\n  * Nested bullet",
      "Multiply 2 * 3 = 6 and use snake_case_identifier or __init__.",
      "Read [the docs](https://example.com/docs) and [note].",
      "```json\n{\"verdict\": \"pass\"}\n```",
      "~~~\nconst x = 1;\n~~~",
      "| Plan | Best For |\n| --- | --- |\n| **Starter** | Solo builders |",
      "A **bold** statement\n\n***\n\nNext paragraph.",
    ];

    for (const sample of completeSamples) {
      expect(stabilizeStreamingMarkdown(sample)).toBe(sample);
    }
  });

  it("closes unclosed fenced code blocks with matching char and length", () => {
    expect(stabilizeStreamingMarkdown("```json\n{\"verdict\": \"rev")).toBe(
      "```json\n{\"verdict\": \"rev\n```",
    );
    expect(stabilizeStreamingMarkdown("```json")).toBe("```json\n```");
    expect(stabilizeStreamingMarkdown("```json\n{\"a\": 1}\n")).toBe(
      "```json\n{\"a\": 1}\n```",
    );
    expect(stabilizeStreamingMarkdown("````ts\nconst n = 1;")).toBe(
      "````ts\nconst n = 1;\n````",
    );
    expect(stabilizeStreamingMarkdown("~~~bash\necho hi")).toBe(
      "~~~bash\necho hi\n~~~",
    );
    // Partial closing fence line inside open fence completes cleanly
    expect(
      stabilizeStreamingMarkdown("```json\n{\"verdict\": \"pass\"}\n``"),
    ).toBe("```json\n{\"verdict\": \"pass\"}\n```");
  });

  it("stabilizes text after a closed fenced code block without touching the code block", () => {
    const input =
      "```json\n{\"raw\": \"**unclosed inside fence\"}\n```\nNow **streaming";
    expect(stabilizeStreamingMarkdown(input)).toBe(
      "```json\n{\"raw\": \"**unclosed inside fence\"}\n```\nNow **streaming**",
    );
  });

  it("handles unclosed inline code backtick spans and dangling trailing backticks", () => {
    expect(stabilizeStreamingMarkdown("Run `npm run test")).toBe(
      "Run `npm run test`",
    );
    expect(stabilizeStreamingMarkdown("Run `")).toBe("Run ");
    expect(stabilizeStreamingMarkdown("Text\n``")).toBe("Text\n");
    expect(stabilizeStreamingMarkdown("Use ``foo`bar")).toBe("Use ``foo`bar``");
    expect(stabilizeStreamingMarkdown("Use ``foo`bar`")).toBe(
      "Use ``foo`bar``",
    );
    expect(stabilizeStreamingMarkdown("Use ``code`")).toBe("Use ``code``");
    expect(stabilizeStreamingMarkdown("Check `a``")).toBe("Check `a`` `");
    // Stabilized outputs are balanced and idempotent
    for (const partial of ["Use ``foo`bar`", "Use ``code`", "Check `a``"]) {
      const stabilized = stabilizeStreamingMarkdown(partial);
      expect(stabilizeStreamingMarkdown(stabilized)).toBe(stabilized);
    }
    // Does not close bold inside an unclosed inline code span
    expect(stabilizeStreamingMarkdown("Check `a ** b")).toBe("Check `a ** b`");
    // Closes outer bold when inline code span inside bold is unclosed
    expect(stabilizeStreamingMarkdown("**See `403")).toBe("**See `403`**");
  });

  it("handles unclosed bold, partial split bold, triple emphasis, and dangling stars", () => {
    expect(stabilizeStreamingMarkdown("This is **bold text")).toBe(
      "This is **bold text**",
    );
    expect(stabilizeStreamingMarkdown("This is **bold text ")).toBe(
      "This is **bold text** ",
    );
    expect(stabilizeStreamingMarkdown("This is **bold*")).toBe(
      "This is **bold**",
    );
    expect(stabilizeStreamingMarkdown("This is **")).toBe("This is ");
    expect(stabilizeStreamingMarkdown("This is **   ")).toBe("This is ");
    expect(stabilizeStreamingMarkdown("This is *")).toBe("This is ");
    expect(stabilizeStreamingMarkdown("*")).toBe("");
    expect(stabilizeStreamingMarkdown("This is ***both")).toBe(
      "This is ***both***",
    );
    expect(stabilizeStreamingMarkdown("This is ***both*")).toBe(
      "This is ***both***",
    );
    expect(stabilizeStreamingMarkdown("This is ***both**")).toBe(
      "This is ***both***",
    );
    expect(stabilizeStreamingMarkdown("This is ***")).toBe("This is ");
    expect(
      stabilizeStreamingMarkdown("First **done** and **second*"),
    ).toBe("First **done** and **second**");
  });

  it("ignores emphasis markers inside inline code spans and preserves list bullets and snake_case", () => {
    expect(stabilizeStreamingMarkdown("Check `**literal` and done")).toBe(
      "Check `**literal` and done",
    );
    expect(stabilizeStreamingMarkdown("Check `~~literal` and **open")).toBe(
      "Check `~~literal` and **open**",
    );
    expect(stabilizeStreamingMarkdown("* ")).toBe("* ");
    expect(stabilizeStreamingMarkdown("Intro\n* ")).toBe("Intro\n* ");
    expect(stabilizeStreamingMarkdown("Intro\n  * bullet item")).toBe(
      "Intro\n  * bullet item",
    );
    expect(stabilizeStreamingMarkdown("field_name_one and snake_case")).toBe(
      "field_name_one and snake_case",
    );
  });

  it("handles unclosed strikethrough and partial closing tilde", () => {
    expect(stabilizeStreamingMarkdown("Price ~~$99")).toBe("Price ~~$99~~");
    expect(stabilizeStreamingMarkdown("Price ~~$99~")).toBe("Price ~~$99~~");
    expect(stabilizeStreamingMarkdown("Price ~~")).toBe("Price ");
    expect(stabilizeStreamingMarkdown("Price ~~   ")).toBe("Price ");
  });

  it("replaces incomplete trailing markdown links with their visible label text", () => {
    expect(
      stabilizeStreamingMarkdown("Read [our guide](https://example.com/do"),
    ).toBe("Read our guide");
    expect(stabilizeStreamingMarkdown("Read [our guide](")).toBe(
      "Read our guide",
    );
    expect(stabilizeStreamingMarkdown("Read [our guide")).toBe(
      "Read our guide",
    );
    expect(stabilizeStreamingMarkdown("Read [")).toBe("Read ");
    expect(
      stabilizeStreamingMarkdown(
        "Compare [A](https://a.test) and [B](https://b.te",
      ),
    ).toBe("Compare [A](https://a.test) and B");
    expect(
      stabilizeStreamingMarkdown("Read [`useStream`](https://example.com/doc"),
    ).toBe("Read `useStream`");
    expect(stabilizeStreamingMarkdown("Read [`useStream")).toBe(
      "Read `useStream`",
    );
    expect(stabilizeStreamingMarkdown("Inspect `arr[0`")).toBe(
      "Inspect `arr[0`",
    );
    expect(
      stabilizeStreamingMarkdown(
        "Type `[` then see [docs](https://example.com/do",
      ),
    ).toBe("Type `[` then see docs");
    expect(
      stabilizeStreamingMarkdown("Use \\[key and [docs](https://example.com/do"),
    ).toBe("Use \\[key and docs");
    expect(stabilizeStreamingMarkdown("Type `[` then see [docs")).toBe(
      "Type `[` then see docs",
    );
    expect(stabilizeStreamingMarkdown("Use \\[key and [docs")).toBe(
      "Use \\[key and docs",
    );
  });

  it("never flashes dangling emphasis or backtick markers across single-character prefixes", () => {
    const sample = "See **bold text** and `code` in [Docs](https://example.com)";
    for (let i = 1; i <= sample.length; i += 1) {
      const stabilized = stabilizeStreamingMarkdown(sample.slice(0, i));
      // Even number of `**` outside code spans and even backticks at every prefix
      const backticks = (stabilized.match(/`/g) ?? []).length;
      expect(backticks % 2).toBe(0);
      expect(stabilized.endsWith(" **")).toBe(false);
      expect(stabilized.endsWith(" *")).toBe(false);
      expect(stabilized).not.toMatch(/\]\(https?:[^)]*$/);
    }
  });

  it("strips dangling empty heading markers at EOF while keeping headings with text", () => {
    expect(stabilizeStreamingMarkdown("###")).toBe("");
    expect(stabilizeStreamingMarkdown("## ")).toBe("");
    expect(stabilizeStreamingMarkdown("Intro text\n\n### ")).toBe(
      "Intro text\n\n",
    );
    expect(stabilizeStreamingMarkdown("Intro text\n###")).toBe(
      "Intro text\n",
    );
    expect(stabilizeStreamingMarkdown("Intro text\n### Summary")).toBe(
      "Intro text\n### Summary",
    );
  });

  it("handles CRLF and CR line endings for fenced code blocks, headings, and horizontal rules", () => {
    expect(
      stabilizeStreamingMarkdown(
        '```json\r\n{"verdict": "pass"}\r\n```\r\nNow **streaming',
      ),
    ).toBe('```json\n{"verdict": "pass"}\n```\nNow **streaming**');

    expect(
      stabilizeStreamingMarkdown('```json\r\n{"verdict": "pass"}\r\n``'),
    ).toBe('```json\n{"verdict": "pass"}\n```');

    expect(
      stabilizeStreamingMarkdown(
        '```json\r{"verdict": "pass"}\r```\rNow **streaming',
      ),
    ).toBe('```json\n{"verdict": "pass"}\n```\nNow **streaming**');

    expect(stabilizeStreamingMarkdown("Intro\r\n### ")).toBe("Intro\n");
    expect(
      stabilizeStreamingMarkdown("A **bold** line\r\n\r\n***\r\n\r\nNext."),
    ).toBe("A **bold** line\n\n***\n\nNext.");

    const crlfSample = '```ts\r\nconst x = 1;\r\n```\r\n**ok';
    const stabilized = stabilizeStreamingMarkdown(crlfSample);
    expect(stabilizeStreamingMarkdown(stabilized)).toBe(stabilized);
  });

  it("stabilizes partial streaming GFM table separator rows while leaving headers, body rows, and complete tables intact", () => {
    // Partial header line alone stays untouched
    expect(stabilizeStreamingMarkdown("| Plan | Best")).toBe("| Plan | Best");

    // Partial separator rows complete to match header column count
    expect(stabilizeStreamingMarkdown("| Plan | Best For |\n|")).toBe(
      "| Plan | Best For |\n| --- | --- |",
    );
    expect(stabilizeStreamingMarkdown("| Plan | Best For |\n| --")).toBe(
      "| Plan | Best For |\n| --- | --- |",
    );
    expect(stabilizeStreamingMarkdown("| Plan | Best For |\n| --- | ")).toBe(
      "| Plan | Best For |\n| --- | --- |",
    );
    expect(
      stabilizeStreamingMarkdown(
        "| Criterion | Bull | Bear | Notes |\n| :--- | ---",
      ),
    ).toBe(
      "| Criterion | Bull | Bear | Notes |\n| :--- | --- | --- | --- |",
    );
    expect(
      stabilizeStreamingMarkdown("| Plan | Best For |\n| :--- | :"),
    ).toBe("| Plan | Best For |\n| :--- | :--- |");
    expect(stabilizeStreamingMarkdown("Plan | Best For\n--- | ")).toBe(
      "Plan | Best For\n--- | ---",
    );

    // Completed tables are untouched
    const completeTables = [
      "| Plan | Best For |\n| --- | --- |",
      "| Plan | Best For |\n| :--- | ---: |\n| Starter | Solo |",
      "| Plan | Best For |\n| - | - |\n| Starter | Solo |",
    ];
    for (const table of completeTables) {
      expect(stabilizeStreamingMarkdown(table)).toBe(table);
    }

    // Partial body rows after a completed separator must never become a second separator
    expect(
      stabilizeStreamingMarkdown("| Plan | Best For |\n| --- | --- |\n|"),
    ).toBe("| Plan | Best For |\n| --- | --- |\n|");
    expect(
      stabilizeStreamingMarkdown(
        "| Plan | Best For |\n| --- | --- |\n| Starter | Solo |\n|",
      ),
    ).toBe("| Plan | Best For |\n| --- | --- |\n| Starter | Solo |\n|");
    expect(
      stabilizeStreamingMarkdown(
        "| Plan | Best For |\n| --- | --- |\n| **Starter",
      ),
    ).toBe("| Plan | Best For |\n| --- | --- |\n| **Starter**");

    // A second table separated by a blank line stabilizes independently
    expect(
      stabilizeStreamingMarkdown(
        "| A | B |\n| --- | --- |\n| 1 | 2 |\n\n| C | D |\n| --",
      ),
    ).toBe("| A | B |\n| --- | --- |\n| 1 | 2 |\n\n| C | D |\n| --- | --- |");

    // Non-table constructs are not misclassified
    expect(stabilizeStreamingMarkdown("# A | B\n|")).toBe("# A | B\n|");
    expect(stabilizeStreamingMarkdown("| A | B |\n| |")).toBe("| A | B |\n| |");
    expect(stabilizeStreamingMarkdown("| A | B |\n| --- | --- | --- |")).toBe(
      "| A | B |\n| --- | --- | --- |",
    );

    // Idempotent across every single-character prefix of a multi-column GFM table
    const fullTable = [
      "| Criterion | Bull | Bear | Notes |",
      "| :--- | --- | ---: | :---: |",
      "| **Risk** | 6/10 | **9/10** | High variance |",
    ].join("\n");
    for (let i = 1; i <= fullTable.length; i += 1) {
      const stabilized = stabilizeStreamingMarkdown(fullTable.slice(0, i));
      expect(stabilizeStreamingMarkdown(stabilized)).toBe(stabilized);
    }
  });

  it("stabilizes unclosed __bold__ at word boundaries while preserving snake_case and intraword identifiers", () => {
    expect(stabilizeStreamingMarkdown("This is __bold text")).toBe(
      "This is __bold text__",
    );
    expect(stabilizeStreamingMarkdown("This is __bold text ")).toBe(
      "This is __bold text__ ",
    );
    expect(stabilizeStreamingMarkdown("This is __bold_")).toBe(
      "This is __bold__",
    );
    expect(stabilizeStreamingMarkdown("This is __")).toBe("This is ");
    expect(stabilizeStreamingMarkdown("This is __   ")).toBe("This is ");
    expect(stabilizeStreamingMarkdown("(__bold")).toBe("(__bold__");
    expect(stabilizeStreamingMarkdown("Check `__bold` and done")).toBe(
      "Check `__bold` and done",
    );
    expect(stabilizeStreamingMarkdown("A __bold__ line\n\n___\n\nNext.")).toBe(
      "A __bold__ line\n\n___\n\nNext.",
    );

    // Intraword underscores, snake_case, spaced underscores, and complete dunders stay untouched
    const untouchedSamples = [
      "foo_bar_baz",
      "foo__bar",
      "foo__bar__baz",
      "my_var__",
      "a __ b",
      "Use __init__ and __name__ safely.",
    ];
    for (const sample of untouchedSamples) {
      expect(stabilizeStreamingMarkdown(sample)).toBe(sample);
    }

    // Prefix walk stays idempotent and never leaves dangling ` __`
    const sample = "Use __bold text__ with snake_case_id and __init__.";
    for (let i = 1; i <= sample.length; i += 1) {
      const stabilized = stabilizeStreamingMarkdown(sample.slice(0, i));
      expect(stabilizeStreamingMarkdown(stabilized)).toBe(stabilized);
      expect(stabilized.endsWith(" __")).toBe(false);
    }
  });

  it("stabilizes 10,000 snake_case_var and asterisk tokens in linear time (< 100ms)", () => {
    const snakePayload = `${"snake_case_var ".repeat(10_000)}**open`;
    const snakeStart = performance.now();
    const snakeOut = stabilizeStreamingMarkdown(snakePayload);
    const snakeElapsedMs = performance.now() - snakeStart;

    expect(snakeOut).toBe(`${snakePayload}**`);
    expect(snakeElapsedMs).toBeLessThan(100);

    const starPayload = `${"a * b ".repeat(10_000)}**done`;
    const starStart = performance.now();
    const starOut = stabilizeStreamingMarkdown(starPayload);
    const starElapsedMs = performance.now() - starStart;

    expect(starOut).toBe(`${starPayload}**`);
    expect(starElapsedMs).toBeLessThan(100);
  });
});

describe("stripMarkdownToPlainText", () => {
  it("strips headings, emphasis, links, blockquotes, fences, and tables into clean plain text", () => {
    const markdown = [
      "### Billing Resolution",
      "> **Note:** See [Help Center](https://example.com/help) for `403` errors.",
      "",
      "| Plan | Price |",
      "| --- | --- |",
      "| **Starter** | ~~$20~~ $15 |",
      "",
      "```json",
      '{"verdict": "pass"}',
      "```",
      "Use __double__ and *italic* with snake_case_key.",
    ].join("\n");

    expect(stripMarkdownToPlainText(markdown)).toBe(
      'Billing Resolution Note: See Help Center for 403 errors. Plan Price Starter $20 $15 {"verdict": "pass"} Use double and italic with snake_case_key.',
    );
  });

  it("returns empty string for empty input and handles partial streaming syntax cleanly", () => {
    expect(stripMarkdownToPlainText("")).toBe("");
    expect(
      stripMarkdownToPlainText("### \nCheck **bold and [Docs](https://ex"),
    ).toBe("Check bold and Docs");
  });

  it("strips asterisk list bullets on lines 2+ without leaking stray asterisks", () => {
    const plain = stripMarkdownToPlainText("Intro\n* First item\n* Second item");
    expect(plain).toBe("Intro First item Second item");
    expect(plain).not.toContain("*");
    expect(stripMarkdownToPlainText("Intro\n  * Indented\n> * Quoted")).toBe(
      "Intro Indented Quoted",
    );
    expect(stripMarkdownToPlainText("Compute 2 * 3 = 6")).toBe(
      "Compute 2 * 3 = 6",
    );
  });

  it("strips CRLF and CR markdown cleanly into plain text", () => {
    const crlf = [
      "### Summary",
      "| Col A | Col B |",
      "| --- | --- |",
      "| **One** | Two |",
      "```json",
      '{"ok": true}',
      "```",
      "* Bullet item",
    ].join("\r\n");

    expect(stripMarkdownToPlainText(crlf)).toBe(
      'Summary Col A Col B One Two {"ok": true} Bullet item',
    );
    expect(stripMarkdownToPlainText("### Title\r\n\r\n###\r\nBody")).toBe(
      "Title Body",
    );
    expect(stripMarkdownToPlainText("```ts\rconst a = 1;\r```\rBody")).toBe(
      "const a = 1; Body",
    );
  });
});
