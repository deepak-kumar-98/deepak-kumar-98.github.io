const whitespace = String.raw`\u0009-\u000d\u001c-\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000`;
const words = new RegExp(`[^${whitespace}]+`, "gu");
const digit = String.raw`\p{Nd}`;
const digits = `${digit}+`;
const wordCharacter = String.raw`[\p{L}\p{N}_]`;
const month = "(?:0?[1-9]|1[012])";
const day = "(?:0?[1-9]|[12][0-9]|3[01])";
const year = `(?:1|2)${digit}{3}`;
const dateSeparator = "[-/.]";

// Keep the order and matching rules in sync with the Python tokenizer.
const tokenPatterns = [
  ["datemonth", `^${month}${dateSeparator}${day}${dateSeparator}${year}$`],
  ["monthdate", `^${day}${dateSeparator}${month}${dateSeparator}${year}$`],
  ["yearmonth", `^${year}${dateSeparator}${month}${dateSeparator}${day}`],
  ["EMAIL1", String.raw`(?:${wordCharacter}|\.)+@${wordCharacter}+\.(?:com|org|co\.in)$`],
  ["url", String.raw`(?:https?://www\.|https?:\\\\www\.)(?:[-a-z0-9]+\.)*([-a-z0-9]+.*)`],
  ["url1", String.raw`(?:www\.)(?:[-a-z0-9]+\.)*([-a-z0-9]+.*)(/[-a-z0-9]+)*`],
  ["BRACKET", String.raw`[()\[\]{}]`],
  ["urdu_year", `^ء${digit}{4}`],
  ["bullets", String.raw`${digits}\.$`],
  ["NUMBER", `^${digits}(?:[,.٫٬]${digits})*[^${whitespace}]*`],
  ["ASSIGN", "[~:]"],
  ["END", "[;!_]"],
  ["EQUAL", "="],
  ["OP", "[-+*/]"],
  ["QUOTES", `["'‘’“”]`],
  ["Fullstop", String.raw`\.+$`],
  ["ellips", String.raw`\.{2,}`],
  ["HYPHEN", "[-+|]"],
  ["Slashes", String.raw`[\\/]`],
  ["COMMA12", "[,%]"],
  ["hin_stop", "।"],
  ["urdu_stop", "۔"],
  ["urdu_comma", "،"],
  ["urdu_semicolon", "؛"],
  ["urdu_question_mark", "؟"],
  ["urdu_percent", "٪"],
  ["quotes_question", "[”?]"],
  ["hashtag", "#"],
  ["join", "–"],
];
const tokenPattern = new RegExp(
  tokenPatterns.map(([name, pattern]) => `(?<${name}>${pattern})`).join("|"),
  "gu",
);

function tokenizeWord(word) {
  const tokens = [];
  let position = 0;
  while (position < word.length) {
    tokenPattern.lastIndex = position;
    const match = tokenPattern.exec(word);
    if (!match) {
      tokens.push(word.slice(position));
      break;
    }

    const matched = match[0];
    if (matched.length === word.length) {
      if (match.groups.urdu_year) {
        tokens.push(word[0], word.slice(1));
      } else {
        tokens.push(word);
      }
      break;
    }

    const end = tokenPattern.lastIndex;
    const isNumber = match.groups.NUMBER || match.groups.bullets;
    // Python slices by code point. JavaScript uses UTF-16 code units.
    const endCharacterLength = matched.codePointAt(matched.length - 2) > 0xffff ? 2 : 1;
    const preceding = word.slice(position, isNumber ? end : end - endCharacterLength);
    if (preceding) tokens.push(preceding);
    if (!isNumber) tokens.push(matched);
    position = end;
  }
  return tokens;
}

export function convertReviewedText(text) {
  const [header, ...rows] = text.split(/\r\n|[\r\n]/);
  const reviewedColumn = header.split("\t").lastIndexOf("Reviewed_Text");
  if (reviewedColumn === -1) {
    throw new Error("Add a Reviewed_Text column to the tab-separated file.");
  }

  const sentences = [];
  for (const row of rows) {
    const sentence = row.split("\t")[reviewedColumn];
    const sentenceWords = sentence?.match(words);
    if (!sentenceWords) continue;

    const tokens = sentenceWords.flatMap(tokenizeWord);
    const tokenLines = tokens.map((token, index) => `${index + 1}\t${token}\tunk`);
    sentences.push(`<Sentence id='${sentences.length + 1}'>\n${tokenLines.join("\n")}\n</Sentence>\n`);
  }
  if (sentences.length === 0) {
    throw new Error("Add at least one nonblank Reviewed_Text value.");
  }
  return `${sentences.join("\n")}\n`;
}

const windowsReservedName = /^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³])$/i;

export function reviewedFilename(filename) {
  const basename = filename.split(/[/\\]/).pop();
  if (!basename.toLowerCase().endsWith(".txt")) {
    throw new Error(`“${basename}” must have a .txt extension.`);
  }
  const stem = basename.slice(0, -4).replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, "_").replace(/^[ .]+|[ .]+$/g, "");
  if (!stem) throw new Error("Use a filename with a name before the .txt extension.");

  const name = `${stem}_reviewed.txt`;
  return windowsReservedName.test(name.split(".")[0].trimEnd()) ? `_${name}` : name;
}

export async function convertReviewedFiles(files) {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const encoder = new TextEncoder();
  const outputs = [];
  const usedNames = new Set();
  const nameKey = (name) => name.normalize("NFC").toLowerCase().toUpperCase();

  for (const file of files) {
    const base = reviewedFilename(file.name);
    const bytes = await file.arrayBuffer();
    let text;
    try {
      text = decoder.decode(bytes);
    } catch {
      throw new Error(`Save “${file.name}” as UTF-8 and try again.`);
    }

    let content;
    try {
      content = encoder.encode(convertReviewedText(text));
    } catch (error) {
      throw new Error(`Could not convert “${file.name}”. ${error.message}`);
    }

    let name = base;
    let number = 2;
    while (usedNames.has(nameKey(name))) {
      name = `${base.slice(0, -4)} (${number}).txt`;
      number += 1;
    }
    usedNames.add(nameKey(name));
    outputs.push({ name, content });
  }

  if (outputs.length === 0) throw new Error("Choose at least one .txt file to convert.");
  return outputs;
}
