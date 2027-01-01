// Finds English text in screens and components that doesn't go through t().
//
//   npx tsx scripts/i18n-scan.ts                 # whole app
//   npx tsx scripts/i18n-scan.ts src/app/scan.tsx src/components/VoiceAdd.tsx
//
// It flags, in .tsx/.ts files under src/app and src/components:
//   • text between JSX tags:                       <Text>Save</Text>
//   • string literals shown from a JSX expression: <Text>{busy ? 'Saving' : 'Save'}</Text>
//   • text-like JSX props:                         <Button label="Save" />, placeholder="Search"
//   • titles in navigator options:                 options={{ title: 'Recipe' }}
//   • alert / confirm text:                        Alert.alert('Oops', 'Try again'), confirm('Delete?', …)
// Strings with no letters ("·", "—", "2×") and the ALLOW list (brand names, units) pass.
// __tests__/i18n.test.ts runs this and expects zero findings.

import * as fs from 'fs';
import * as path from 'path';
import ts from 'typescript';

/** Text that's the same in every language. Compared after trimming. */
export const ALLOW = new Set<string>([
  'Already Dinner',
  'Already Dinner Pro',
  'Pro',
  'OK',
  'YouTube',
  'Instagram',
  'TikTok',
  'Google',
  'Stripe',
  'Instacart',
  'Amazon',
  'Walmart',
  'Kroger',
  'Ninja Creami',
  'Air fryer',
  'English',
  'Español',
  'kcal',
  'g',
  'kg',
  'ml',
  'L',
  'oz',
  'lb',
  'min',
  'h',
  '°C',
  '°F',
  'AI',
  'IA',
  'B12',
  'x',
]);

/** Files that stay in English on purpose (owner-only screens). */
export const SKIP_FILES = new Set<string>(['src/components/AdminStats.tsx']);
/** Folders that stay in English on purpose: the Admin pages and their parts. */
export const SKIP_DIRS = new Set<string>(['src/app/admin', 'src/components/admin']);

// JSX props that show text to the user.
const TEXT_PROPS = new Set([
  'title',
  'label',
  'placeholder',
  'accessibilityLabel',
  'accessibilityHint',
  'aria-label',
  'message',
  'text',
  'subtitle',
  'hint',
  'body',
  'heading',
  'caption',
  'note',
  'empty',
  'emptyText',
  'description',
  'headerTitle',
  'tabBarLabel',
  'confirmLabel',
  'cta',
  'badge',
  'detail',
  'help',
  'sub',
  'question',
  'prompt',
  'tip',
  'tag',
  'buttonLabel',
]);
// Object keys (navigator options etc.) that show text.
const TEXT_KEYS = new Set(['title', 'headerTitle', 'tabBarLabel', 'headerBackTitle', 'label', 'placeholder', 'message', 'text', 'body', 'name']);
// Calls whose string arguments are shown.
const TEXT_CALLS = new Set(['alert', 'confirm', 'prompt', 'notify', 'showToast', 'toast', 'setError', 'setMessage', 'setNote', 'setStatus', 'setInfo', 'setNotice', 'setHint', 'setToast', 'say', 'flash']);

export interface Finding {
  file: string;
  line: number;
  text: string;
  kind: 'jsx-text' | 'jsx-expr' | 'prop' | 'option' | 'call';
}

const hasWords = (s: string) => /[A-Za-zÁÉÍÓÚáéíóúñÑ]{2,}/.test(s);
function shown(s: string): boolean {
  const v = s.replace(/\s+/g, ' ').trim();
  if (!v || !hasWords(v)) return false;
  if (ALLOW.has(v)) return false;
  // URLs, routes, ids, emails, file names.
  if (/^(https?:|mailto:|\/|#|\.\/|[\w.+-]+@[\w-]+\.)/.test(v)) return false;
  if (/^[a-z0-9]+([-_./:][a-z0-9]+)+$/i.test(v)) return false;
  return true;
}

/** String-ish expressions that end up as text: literals, templates, and the branches of ?:, &&, ||, ??. */
function shownStrings(e: ts.Expression | undefined, out: { node: ts.Node; text: string }[]) {
  if (!e) return;
  if (ts.isParenthesizedExpression(e)) return shownStrings(e.expression, out);
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) {
    out.push({ node: e, text: e.text });
    return;
  }
  if (ts.isTemplateExpression(e)) {
    const parts = [e.head.text, ...e.templateSpans.map((s) => s.literal.text)].join(' ');
    out.push({ node: e, text: parts });
    for (const s of e.templateSpans) shownStrings(s.expression, out);
    return;
  }
  if (ts.isConditionalExpression(e)) {
    shownStrings(e.whenTrue, out);
    shownStrings(e.whenFalse, out);
    return;
  }
  if (ts.isBinaryExpression(e)) {
    const op = e.operatorToken.kind;
    if (op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) {
      if (op !== ts.SyntaxKind.AmpersandAmpersandToken) shownStrings(e.left, out);
      shownStrings(e.right, out);
    }
    if (op === ts.SyntaxKind.PlusToken) {
      shownStrings(e.left, out);
      shownStrings(e.right, out);
    }
  }
}

const calleeName = (c: ts.CallExpression): string | undefined =>
  ts.isIdentifier(c.expression) ? c.expression.text : ts.isPropertyAccessExpression(c.expression) ? c.expression.name.text : undefined;

export function scanSource(file: string, source: string): Finding[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: Finding[] = [];
  const add = (node: ts.Node, text: string, kind: Finding['kind']) => {
    if (!shown(text)) return;
    // `// i18n-ignore` on the line (or the line before) skips it.
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
    const lines = source.split('\n');
    if (/i18n-ignore/.test(lines[line] ?? '') || /i18n-ignore/.test(lines[line - 1] ?? '')) return;
    found.push({ file, line: line + 1, text: text.replace(/\s+/g, ' ').trim(), kind });
  };
  const visit = (n: ts.Node) => {
    if (ts.isJsxText(n)) add(n, n.text, 'jsx-text');
    else if (ts.isJsxExpression(n) && n.expression && !ts.isJsxAttribute(n.parent)) {
      const out: { node: ts.Node; text: string }[] = [];
      shownStrings(n.expression, out);
      out.forEach((o) => add(o.node, o.text, 'jsx-expr'));
    } else if (ts.isJsxAttribute(n)) {
      const name = n.name.getText(sf);
      if (TEXT_PROPS.has(name) && n.initializer) {
        if (ts.isStringLiteral(n.initializer)) add(n.initializer, n.initializer.text, 'prop');
        else if (ts.isJsxExpression(n.initializer)) {
          const out: { node: ts.Node; text: string }[] = [];
          shownStrings(n.initializer.expression, out);
          out.forEach((o) => add(o.node, o.text, 'prop'));
        }
      }
    } else if (ts.isPropertyAssignment(n) && TEXT_KEYS.has(n.name.getText(sf).replace(/['"]/g, ''))) {
      // Only inside JSX (navigator options) or a screen-options object.
      let p: ts.Node | undefined = n.parent;
      let inJsx = false;
      while (p) {
        if (ts.isJsxAttribute(p) || ts.isJsxExpression(p)) {
          inJsx = true;
          break;
        }
        p = p.parent;
      }
      if (inJsx) {
        const out: { node: ts.Node; text: string }[] = [];
        shownStrings(n.initializer, out);
        out.forEach((o) => add(o.node, o.text, 'option'));
      }
    } else if (ts.isCallExpression(n)) {
      const name = calleeName(n);
      if (name && TEXT_CALLS.has(name)) {
        for (const a of n.arguments) {
          const out: { node: ts.Node; text: string }[] = [];
          shownStrings(a, out);
          out.forEach((o) => add(o.node, o.text, 'call'));
          // Alert.alert buttons: [{ text: 'Delete' }]
          if (ts.isArrayLiteralExpression(a)) {
            for (const el of a.elements) {
              if (!ts.isObjectLiteralExpression(el)) continue;
              for (const prop of el.properties) {
                if (ts.isPropertyAssignment(prop) && prop.name.getText(sf) === 'text') {
                  const o2: { node: ts.Node; text: string }[] = [];
                  shownStrings(prop.initializer, o2);
                  o2.forEach((o) => add(o.node, o.text, 'call'));
                }
              }
            }
          }
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

export function appFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = path.posix.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(rel)) walk(rel);
      } else if (/\.tsx?$/.test(e.name) && !SKIP_FILES.has(rel)) out.push(rel);
    }
  };
  walk('src/app');
  walk('src/components');
  return out.sort();
}

export function scanApp(root: string, files = appFiles(root)): Finding[] {
  return files.flatMap((f) => scanSource(f, fs.readFileSync(path.join(root, f), 'utf8')));
}

if (require.main === module) {
  const root = path.resolve(__dirname, '..');
  const args = process.argv.slice(2);
  const findings = scanApp(root, args.length ? args.map((a) => path.relative(root, path.resolve(a)).split(path.sep).join('/')) : undefined);
  for (const f of findings) console.log(`${f.file}:${f.line}  [${f.kind}]  ${f.text}`);
  const byFile = new Map<string, number>();
  for (const f of findings) byFile.set(f.file, (byFile.get(f.file) ?? 0) + 1);
  console.log(`\n${findings.length} untranslated strings in ${byFile.size} files`);
  process.exitCode = findings.length ? 1 : 0;
}
