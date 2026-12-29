import { describe, expect, it } from "vitest";
import { markdownToWiki, wikiToMarkdown } from "../wiki";

const URL_WITH_UNDERSCORES =
  "https://example.test/path_with_underscores/archive_file.tar.gz?query=one_two&sort=three_four";

describe("markdownToWiki", () => {
  it("converts headings, lists, and emphasis", () => {
    expect(
      markdownToWiki(`# Title

- one
- two

**bold** and *italic* and \`code\``),
    ).toBe(`h1. Title

* one
* two

*bold* and _italic_ and {{code}}`);
  });

  it("wraps fenced code", () => {
    expect(markdownToWiki("```js\nconst x = 1;\n```")).toBe("{code:js}\nconst x = 1;\n{code}");
  });

  it("escapes wiki markup characters in plain text", () => {
    expect(markdownToWiki("underscores_here and [brackets] {braces} | pipe \\ slash")).toBe(
      "underscores\\_here and \\[brackets\\] \\{braces\\} \\| pipe \\\\ slash",
    );
  });

  it("keeps underscores in file names literal", () => {
    expect(markdownToWiki("example_archive_file.tar.gz")).toBe(
      "example\\_archive\\_file.tar.gz",
    );
  });

  it("does not let wiki formatting rewrite headings, lists, or inline code", () => {
    expect(markdownToWiki("# example_logs\n\n- item_one\n- `code_with_underscores`")).toBe(
      "h1. example\\_logs\n\n* item\\_one\n* {{code_with_underscores}}",
    );
  });

  it("protects underscores in bare URLs without changing the URL", () => {
    expect(markdownToWiki(`Logs: ${URL_WITH_UNDERSCORES}`)).toBe(
      `Logs: [${URL_WITH_UNDERSCORES}]`,
    );
  });

  it("escapes a Markdown link label but preserves underscores in its URL", () => {
    expect(markdownToWiki(`[example logs](${URL_WITH_UNDERSCORES})`)).toBe(
      `[example logs|${URL_WITH_UNDERSCORES}]`,
    );
  });

  it("preserves literal underscores inside code blocks", () => {
    expect(markdownToWiki("```\nexample_archive_file.tar.gz\n```")).toBe(
      "{code}\nexample_archive_file.tar.gz\n{code}",
    );
  });
});

describe("wikiToMarkdown", () => {
  it("round-trips a simple document", () => {
    const wiki = "h2. Hello\n\n* item\n\n*bold*";
    expect(wikiToMarkdown(wiki)).toBe("## Hello\n\n- item\n\n**bold**");
  });

  it("returns empty for non-strings", () => {
    expect(wikiToMarkdown(null)).toBe("");
    expect(wikiToMarkdown({ nope: true })).toBe("");
  });

  it("preserves underscores in bare URLs", () => {
    expect(wikiToMarkdown(URL_WITH_UNDERSCORES)).toBe(URL_WITH_UNDERSCORES);
    expect(wikiToMarkdown(`Logs: ${URL_WITH_UNDERSCORES}.`)).toBe(
      `Logs: ${URL_WITH_UNDERSCORES}.`,
    );
  });

  it("preserves underscores in wiki link targets while converting the label", () => {
    expect(wikiToMarkdown(`[_example_ logs|${URL_WITH_UNDERSCORES}]`)).toBe(
      `[*example* logs](${URL_WITH_UNDERSCORES})`,
    );
  });

  it("preserves bracketed URL links", () => {
    expect(wikiToMarkdown(`[${URL_WITH_UNDERSCORES}]`)).toBe(URL_WITH_UNDERSCORES);
  });

  it("does not turn escaped or intraword underscores into italic text", () => {
    expect(wikiToMarkdown("example\\_archive\\_file.tar.gz")).toBe(
      "example_archive_file.tar.gz",
    );
    expect(wikiToMarkdown("foo_bar_baz_qux")).toBe("foo_bar_baz_qux");
  });

  it("still converts Jira italic and bold markup", () => {
    expect(wikiToMarkdown("_italic_ and *bold*")).toBe("*italic* and **bold**");
  });

  it("preserves inline code and code blocks", () => {
    expect(wikiToMarkdown("{{example_logs}}")).toBe("`example_logs`");
    expect(wikiToMarkdown("{code}\nexample_logs\n{code}")).toBe(
      "```\nexample_logs\n```",
    );
  });
});

describe("round-trip conversion", () => {
  it("round-trips a URL with underscores", () => {
    const markdown = `Logs: ${URL_WITH_UNDERSCORES}`;
    const wiki = markdownToWiki(markdown);
    expect(wiki).toBe(`Logs: [${URL_WITH_UNDERSCORES}]`);
    expect(wikiToMarkdown(wiki)).toBe(markdown);
  });

  it("round-trips underscores in plain text and URLs", () => {
    const markdown = `Files example_archive_file.tar.gz and foo_bar_baz_qux: ${URL_WITH_UNDERSCORES}`;
    const wiki = markdownToWiki(markdown);
    expect(wiki).toBe(
      `Files example\\_archive\\_file.tar.gz and foo\\_bar\\_baz\\_qux: [${URL_WITH_UNDERSCORES}]`,
    );
    expect(wikiToMarkdown(wiki)).toBe(markdown);
  });

  it("round-trips a Markdown link with underscores in the label and URL", () => {
    const markdown = `[example logs](${URL_WITH_UNDERSCORES})`;
    const wiki = markdownToWiki(markdown);
    expect(wiki).toBe(`[example logs|${URL_WITH_UNDERSCORES}]`);
    expect(wikiToMarkdown(wiki)).toBe(markdown);
  });

  it("round-trips headings, lists, emphasis, links, and code", () => {
    const markdown = `# example_Report

- **bold_item** and *italic_item* with [link_label](https://example.test/a_b_c?x=1_2)
- \`inline_code\`

\`\`\`
fenced_code_value
\`\`\``;
    const wiki = markdownToWiki(markdown);
    expect(wikiToMarkdown(wiki)).toBe(markdown);
  });
});
