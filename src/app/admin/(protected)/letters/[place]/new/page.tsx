import { requireActor } from "@/lib/session";
import { getLetterForm } from "@/modules/registry";
import { load } from "../../../_registry/load";
import { Text } from "../../../_registry/ltr-text";
import { Day, FileLinks, FileName } from "../../../_registry/register-parts";
import { Empty, Facts, PageHeader, Section } from "../../../_registry/ui";
import { LetterForm } from "../../letter-form";
import { LetterNo } from "../../parts";

export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Recording a letter (increment 12b1): ?dir=out or in, ?reply= the letter it
 * answers, or ?source= a letter another level of the troop sent here.
 */
export default async function NewLetterPage({
  params,
  searchParams,
}: {
  params: Promise<{ place: string }>;
  searchParams: Promise<{ dir?: string | string[]; reply?: string | string[]; source?: string | string[] }>;
}) {
  const actor = await requireActor();
  const { place: key } = await params;
  const sp = await searchParams;
  const form = await load(() =>
    getLetterForm(actor, {
      place: key,
      direction: one(sp.dir) === "out" ? "OUTGOING" : "INCOMING",
      replyTo: one(sp.reply),
      source: one(sp.source),
    }),
  );
  const { place, direction, source } = form;
  const incoming = direction === "INCOMING";

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={source ? "تسجيل كتاب من داخل الفوج" : incoming ? "تسجيل كتاب وارد" : "تسجيل كتاب صادر"}
        back={{ href: `/admin/letters/${place.key}?dir=${incoming ? "in" : "out"}`, label: `${incoming ? "الوارد" : "الصادر"}: ${place.title}` }}
        subtitle={form.first ? undefined : "يأخذ الكتاب رقمه ومتسلسله عند الحفظ."}
      />
      {source && (
        <Section title="الكتاب كما أُرسل">
          <Facts
            items={[
              { label: "الموضوع", value: <Text value={source.subject} /> },
              { label: "المرسِل", value: source.from },
              { label: "رقم صادرها", value: <LetterNo value={source.number} /> },
              { label: "تاريخ الإرسال", value: <Day value={source.date} /> },
            ]}
          />
          <div className="mt-4">
            {source.files.length === 0 ? (
              <Empty>لم يُرفق به ملفّ.</Empty>
            ) : (
              <ul className="space-y-3">
                {source.files.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-purple/10 p-3">
                    <FileName name={f.originalName} size={f.sizeBytes} />
                    <FileLinks href={`/admin/letters/files/${f.id}`} name={f.originalName} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Section>
      )}
      <Section title={source ? `في وارد ${place.title}` : "بيانات الكتاب"}>
        <LetterForm
          place={place.key}
          direction={direction}
          year={form.today.getUTCFullYear()}
          today={day(form.today)}
          first={form.first}
          source={source?.id}
          sentOn={source ? day(source.date) : undefined}
          replies={form.replies}
          reply={form.reply}
          targets={form.targets}
        />
      </Section>
    </div>
  );
}
