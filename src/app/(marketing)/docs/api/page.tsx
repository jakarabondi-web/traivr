import type { Metadata } from "next";
import Link from "next/link";

import { appUrl } from "@/lib/app-url";
import { EXAMPLES } from "@/lib/api/examples";
import { ENDPOINTS, TASK_FIELDS, type Param } from "@/lib/api/reference";
import { CodeBlock } from "@/components/shared/code-block";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "API guide",
  description: "Connect your models to Traivr: send tasks, get them answered and reviewed by people, and collect the results by API.",
};

const EVENTS = [
  ["task.completed", "A task has all the accepted answers it needs."],
  ["task.reviewed", "A reviewer decided on one answer. Includes the decision."],
  ["export.ready", "An export you asked for is ready to download."],
  ["project.live", "A project was approved and opened to trainers."],
];
const SECTIONS = [["start", "Quick start"], ["test", "Test mode"], ["types", "Task types"], ["results", "Results"], ["alerts", "Alerts"], ["reference", "Reference"], ["limits", "Limits and errors"]];

function Params({ title, items }: { title: string; items: Param[] }) {
  return (
    <div>
      <p className="text-sm font-medium">{title}</p>
      <dl className="mt-1 divide-y divide-border text-sm">
        {items.map((p) => (
          <div key={p.name} className="py-2 sm:grid sm:grid-cols-[14rem_1fr] sm:gap-4">
            <dt><code className="font-mono text-[13px] font-medium">{p.name}</code> <span className="text-xs text-muted-foreground">{p.type}{p.required ? ", required" : ""}</span></dt>
            <dd className="text-muted-foreground">{p.text}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function ApiGuidePage() {
  const base = appUrl();
  const x = EXAMPLES(base);
  return (
    <div className="mx-auto max-w-4xl space-y-14 px-4 py-14 sm:px-6">
      <header className="space-y-4">
        <h1 className="text-4xl font-semibold tracking-tight">Connect your models to people</h1>
        <p className="max-w-2xl text-lg text-muted-foreground">Send tasks, have them answered and reviewed by people, and collect the results. Everything is JSON over HTTPS.</p>
        <div className="flex flex-wrap gap-3">
          <Button variant="violet" asChild><Link href="/register?role=client">Get an API key</Link></Button>
          <Button variant="outline" asChild><a href="/openapi.json">OpenAPI file</a></Button>
        </div>
        <nav aria-label="On this page" className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {SECTIONS.map(([id, label]) => <a key={id} href={`#${id}`} className="py-1.5 underline underline-offset-4">{label}</a>)}
        </nav>
      </header>

      <section id="start" className="scroll-mt-24 space-y-5">
        <h2 className="text-2xl font-semibold">Quick start</h2>
        <p>Create a key under <strong>API &amp; webhooks</strong> in your account, then save it as <code>TRAIVR_KEY</code>. Keep it on your server.</p>
        <CodeBlock label="1. Create a project" code={x.create} />
        <CodeBlock label="2. Send tasks" code={x.send} />
        <CodeBlock label="3. Open it to trainers" code={x.open} />
        <CodeBlock label="4. Collect accepted answers" code={x.collect} />
        <p className="text-muted-foreground">We approve each new company once before its first project opens. You can create projects and send tasks while you wait.</p>
      </section>

      <section id="test" className="scroll-mt-24 space-y-3">
        <h2 className="text-2xl font-semibold">Test mode</h2>
        <p>A key that starts with <code>tra_test_</code> checks everything you send, gives you the same errors, and saves nothing. With a live key, add <code>&quot;dry_run&quot;: true</code> when you send tasks to do the same for one batch.</p>
      </section>

      <section id="types" className="scroll-mt-24 space-y-5">
        <h2 className="text-2xl font-semibold">Task types</h2>
        <p>Every task may also carry <code>external_ref</code> (your own id), <code>context</code>, <code>is_gold</code> and <code>expected_answer</code>. Sending the same <code>external_ref</code> again never makes a second task, so it&apos;s safe to retry.</p>
        <div className="divide-y divide-border rounded-xl border border-border">
          {TASK_FIELDS.map((t) => (
            <div key={t.type} className="space-y-1 p-4 text-sm">
              <code className="break-all font-mono text-[13px] font-semibold">{t.type}</code>
              <p><span className="text-muted-foreground">You send:</span> {t.fields}</p>
              <p><span className="text-muted-foreground">You get:</span> {t.collects}</p>
            </div>
          ))}
        </div>
        <p>Nothing fits? Use <code>CUSTOM</code> and describe your own work screen. Fields can be text, textarea, select, rating, boolean or ranking.</p>
        <CodeBlock label="Body for POST /api/v1/projects" code={x.custom} />
      </section>

      <section id="results" className="scroll-mt-24 space-y-5">
        <h2 className="text-2xl font-semibold">Results</h2>
        <p>Every answer is checked by a second person. An answer that&apos;s turned down goes back to someone else, so you still get what you asked for.</p>
        <CodeBlock label="One answer" code={x.answer} />
        <p><code>annotator_id</code> is the same for one person across all your projects, so you can measure agreement. It tells you nothing about who they are.</p>
        <p>To keep up with new results, poll with <code>reviewed_since</code>. Work can be accepted well after it was submitted, so <code>since</code> can miss some.</p>
        <CodeBlock label="Python: read every accepted answer" code={x.python} />
      </section>

      <section id="alerts" className="scroll-mt-24 space-y-5">
        <h2 className="text-2xl font-semibold">Alerts (webhooks)</h2>
        <p>Add your address under <strong>API &amp; webhooks</strong> and press <strong>Send test</strong>. Answer with any 2xx code within 8 seconds.</p>
        <dl className="divide-y divide-border rounded-xl border border-border text-sm">
          {EVENTS.map(([name, text]) => <div key={name} className="p-4"><dt><code className="font-mono text-[13px] font-semibold">{name}</code></dt><dd className="text-muted-foreground">{text}</dd></div>)}
        </dl>
        <p>If your system is down we try again for about three days. The same alert can arrive twice, so ignore an <code>id</code> you&apos;ve already handled.</p>
        <CodeBlock label="Node: check an alert is really from us" code={x.verify} />
      </section>

      <section id="reference" className="scroll-mt-24 space-y-5">
        <h2 className="text-2xl font-semibold">Reference</h2>
        {ENDPOINTS.map((e) => (
          <article key={e.method + e.path} className="space-y-4 rounded-xl border border-border p-5">
            <div>
              <h3 className="font-semibold">{e.title}</h3>
              <p className="mt-1 break-all font-mono text-[13px]"><strong>{e.method}</strong> {e.path}{e.write ? <span className="ml-2 font-sans text-xs text-muted-foreground">needs a key with write access</span> : null}</p>
            </div>
            {e.query ? <Params title="Query" items={e.query} /> : null}
            {e.body ? <Params title="Body" items={e.body} /> : null}
          </article>
        ))}
      </section>

      <section id="limits" className="scroll-mt-24 space-y-3">
        <h2 className="text-2xl font-semibold">Limits and errors</h2>
        <p>Each key can make 240 calls a minute. Past that you get <code>429</code> and a <code>Retry-After</code> header. A batch can hold 5,000 tasks and 2 MB.</p>
        <p>Errors look like <code>{`{"error":{"code","message"}}`}</code>. When part of a batch is wrong, the good tasks are saved and <code>rejected</code> lists the rest by position.</p>
        <p>Stuck? <Link href="/contact" className="underline underline-offset-4">Talk to us</Link>.</p>
      </section>
    </div>
  );
}
