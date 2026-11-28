// Sign-in code emails: the code leads the subject and the first line, next to the word "code",
// so phones show it in the notification and mail apps can offer "Copy code".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const tpl = readFileSync(new URL("../supabase/functions/_shared/templates.ts", import.meta.url), "utf8");
const acct = readFileSync(new URL("../supabase/functions/account/index.ts", import.meta.url), "utf8");
const signin = tpl.slice(tpl.indexOf("  signin: (m, extra)"), tpl.indexOf("  promoter_invite:"));
assert.match(signin, /`\$\{code\} is your Subduction sign-in code`/, "shared subject starts with the code");
assert.match(signin, /Your Subduction sign-in code is \$\{code\}/, "shared first line names the code");
assert.ok(signin.indexOf("${codeRow}") < signin.indexOf("${lead}"), "shared: code shows before the instructions");
assert.ok(signin.indexOf("${codeRow}") < signin.indexOf('href="${u}"'), "shared: code shows before the link");
assert.doesNotMatch(signin, /wrap\(/, "sign-in stays off the newsletter wrapper");
const send = acct.slice(acct.indexOf("async function sendSignin"), acct.indexOf("account: sign-in email failed"));
assert.match(send, /subject: `\$\{code\} is your Subduction sign-in code`/, "account subject starts with the code");
assert.match(send, /\[`Your Subduction sign-in code is \$\{code\}`/, "account text starts with the code");
assert.ok(send.indexOf("letter-spacing:8px") < send.indexOf('href="${url}"'), "account: code shows before the button");
console.log("signin-code checks passed");
