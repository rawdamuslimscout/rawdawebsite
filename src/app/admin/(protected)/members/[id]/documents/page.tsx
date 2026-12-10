import Link from "next/link";
import { Download, ExternalLink, FileText } from "lucide-react";
import { requireActor } from "@/lib/session";
import { getMemberDocumentsScreen } from "@/modules/registry";
import {
  DOCUMENT_CATEGORY_LABELS,
  DOCUMENT_STATE_LABELS,
  DOCUMENT_STATUS_LABELS,
  SENSITIVITY_LABELS,
  formatDateTime,
} from "@/modules/registry/labels";
import { RECORD_KIND_LABEL, classRank, parseRecordRef } from "@/modules/registry/document-rules";
import { load } from "../../../_registry/load";
import { ActionForm, Disclosure } from "../../../_registry/forms";
import { buttonClass } from "../../../_registry/buttons";
import { Badge, Empty, Field, MemberTabs, PageHeader, Section, inputClass } from "../../../_registry/ui";
import { DocumentUploadForm } from "../../../_registry/document-upload";
import { finishUploadAction, rejectDocumentAction, startUploadAction, verifyDocumentAction, withdrawDocumentAction } from "./actions";

export const dynamic = "force-dynamic";

const STATUS_TONE = { PENDING: "amber", VERIFIED: "green", REJECTED: "red" } as const;
const CLASS_TONE = { PERSONAL: "purple", RESTRICTED: "amber", HEALTH: "red" } as const;

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} ميغابايت` : `${Math.max(1, Math.round(bytes / 1024))} كيلوبايت`;

/**
 * A member's documents (02 §7). The list shows only the classes the reader
 * may see; files open through an audited, 60-second link to the private
 * bucket, in a new tab and from the storage's own origin. Uploads go straight
 * from the browser to that bucket. A document may be for a file field of the
 * form (increment 5b): opened from that field (?field=), the form starts on it.
 * A document may support a record (increment 5c): opened from the record
 * (?record=KIND:id), the page shows that record's documents and the form
 * starts on it.
 */
export default async function MemberDocumentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ field?: string | string[]; record?: string | string[] }>;
}) {
  const actor = await requireActor();
  const { id } = await params;
  const { field: fieldParam, record: recordParam } = await searchParams;
  const initialField = typeof fieldParam === "string" ? fieldParam : null;
  const recordKey = parseRecordRef(recordParam);
  const initialRecord = recordKey ? `${recordKey.kind}:${recordKey.id}` : null;
  const { member, documents, can } = await load(() => getMemberDocumentsScreen(actor, id));
  const m = member.id;
  const start = startUploadAction.bind(null, m);
  const finish = finishUploadAction.bind(null, m);
  // Opened from a record: its documents only (the name comes from them, or from the records the reader may add to).
  const shown = initialRecord ? documents.filter((d) => d.record?.ref === initialRecord) : documents;
  const recordLabel = initialRecord
    ? (shown.find((d) => d.record)?.record?.label ?? can.uploadRecords.find((r) => r.ref === initialRecord)?.label ?? null)
    : null;
  const current = shown.filter((d) => d.state === "current");
  const past = shown.filter((d) => d.state !== "current");

  return (
    <div>
      <PageHeader
        title={member.fullName}
        back={{ href: "/admin/members", label: "الأعضاء" }}
        subtitle={
          <Badge>
            <span dir="ltr">{member.memberCode}</span>
          </Badge>
        }
      />
      <MemberTabs memberId={m} current="documents" show={{ profile: can.viewProfile, health: can.viewHealth }} />

      {recordKey && (
        <p className="mb-4 rounded-xl bg-brand-purple/5 px-4 py-3 text-sm text-gray-700">
          وثائق {RECORD_KIND_LABEL[recordKey.kind]}
          {recordLabel ? `: ${recordLabel}` : ""} فقط.{" "}
          <Link href={`/admin/members/${m}/documents`} className="font-semibold text-brand-purple hover:underline">
            عرض كلّ الوثائق
          </Link>
        </p>
      )}

      {can.upload && (
        <Section
          title="رفع وثيقة"
          description="يُرسل الملف مباشرة إلى التخزين الخاصّ للفوج (لا رابط عامًّا له)، ثم يُتحقّق من نوعه وحجمه. تبقى الوثيقة «بانتظار التحقّق» حتى يراجعها شخص آخر غير من رفعها."
        >
          <Disclosure
            label="رفع وثيقة جديدة"
            defaultOpen={(!!initialField && can.uploadFields.some((f) => f.key === initialField)) || (!!initialRecord && can.uploadRecords.some((r) => r.ref === initialRecord))}
          >
            <DocumentUploadForm
              start={start}
              finish={finish}
              categories={can.uploadCategories}
              fields={can.uploadFields}
              initialField={initialField}
              records={can.uploadRecords}
              recordCategories={can.recordCategories}
              initialRecord={initialRecord}
              classes={can.uploadClasses}
            />
          </Disclosure>
        </Section>
      )}

      <Section title="الوثائق الحالية" description="لا تظهر إلا الوثائق التي تسمح صلاحياتك بالاطّلاع عليها. كلّ فتح أو تنزيل يُسجَّل في سجلّ العمليات.">
        {current.length === 0 ? (
          <Empty>لا توجد وثائق.</Empty>
        ) : (
          <ul className="space-y-4">
            {current.map((d) => (
              <DocumentCard key={d.id} memberId={m} doc={d} start={start} finish={finish} uploadClasses={can.uploadClasses} />
            ))}
          </ul>
        )}
      </Section>

      {past.length > 0 && (
        <Section title="نسخ سابقة ووثائق مسحوبة" description="تبقى للاطّلاع على تاريخ الملف: النسخ المستبدلة يمكن فتحها، والمسحوبة أو المتلَفة بقي سجلّها فقط.">
          <ul className="space-y-4">
            {past.map((d) => (
              <DocumentCard key={d.id} memberId={m} doc={d} start={start} finish={finish} uploadClasses={can.uploadClasses} />
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

type Screen = Awaited<ReturnType<typeof getMemberDocumentsScreen>>;
type Doc = Screen["documents"][number];

function DocumentCard({
  memberId,
  doc: d,
  start,
  finish,
  uploadClasses,
}: {
  memberId: string;
  doc: Doc;
  start: Parameters<typeof DocumentUploadForm>[0]["start"];
  finish: Parameters<typeof DocumentUploadForm>[0]["finish"];
  uploadClasses: Screen["can"]["uploadClasses"];
}) {
  const href = `/admin/members/${memberId}/documents/${d.id}`;
  return (
    <li className="rounded-2xl border border-brand-purple/10 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-semibold text-gray-900">
            <FileText className="h-4 w-4 shrink-0 text-brand-purple" aria-hidden="true" />
            {d.field ? d.field.label : DOCUMENT_CATEGORY_LABELS[d.category]}
            {d.title && <span className="font-normal text-gray-600">— {d.title}</span>}
          </p>
          {d.field && <p className="mt-0.5 text-xs text-gray-500">{DOCUMENT_CATEGORY_LABELS[d.category]} · وثيقة تطلبها الاستمارة</p>}
          {d.record && (
            <p className="mt-0.5 text-xs text-gray-500">
              تخصّ {RECORD_KIND_LABEL[d.record.kind]}: {d.record.label}
              {d.record.removed ? " (سجلّ أُزيل من الملف)" : d.record.ended ? " (انتهى)" : ""}
            </p>
          )}
          <p className="mt-1 break-all text-sm text-gray-500" dir="auto">
            {d.originalName} · {formatSize(d.sizeBytes)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone={CLASS_TONE[d.sensitivity]}>{SENSITIVITY_LABELS[d.sensitivity]}</Badge>
          {d.state === "current" || d.state === "replaced" ? (
            <Badge tone={STATUS_TONE[d.reviewStatus]}>{DOCUMENT_STATUS_LABELS[d.reviewStatus]}</Badge>
          ) : null}
          {d.state !== "current" && <Badge tone="gray">{DOCUMENT_STATE_LABELS[d.state]}</Badge>}
          {d.expired && d.state === "current" && <Badge tone="red">منتهية الصلاحية</Badge>}
        </div>
      </div>

      <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm text-gray-600 sm:grid-cols-2">
        <div>
          <dt className="inline">رُفعت: </dt>
          <dd className="inline">
            {formatDateTime(d.uploadedAt)} — {d.uploadedBy}
          </dd>
        </div>
        {(d.issuedOn || d.expiresOn) && (
          <div>
            <dt className="inline">الإصدار / الانتهاء: </dt>
            <dd className="inline" dir="ltr">
              {d.issuedOn ?? "—"} / {d.expiresOn ?? "—"}
            </dd>
          </div>
        )}
        {d.reviewedAt && (
          <div className="sm:col-span-2">
            <dt className="inline">{d.reviewStatus === "REJECTED" ? "رُفضت: " : "وُثّقت: "}</dt>
            <dd className="inline">
              {formatDateTime(d.reviewedAt)} — {d.reviewedBy}
              {d.reviewNote && <span className="block text-gray-700">{d.reviewNote}</span>}
            </dd>
          </div>
        )}
        {d.withdrawnAt && (
          <div className="sm:col-span-2">
            <dt className="inline">سُحبت: </dt>
            <dd className="inline">
              {formatDateTime(d.withdrawnAt)} — {d.withdrawnBy}: {d.withdrawReason}
            </dd>
          </div>
        )}
        {d.purgedAt && (
          <div className="sm:col-span-2">
            <dt className="inline">أُتلف الملف: </dt>
            <dd className="inline">{formatDateTime(d.purgedAt)} (انتهت مدّة حفظه)</dd>
          </div>
        )}
      </dl>

      <div className="mt-4 flex flex-wrap items-start gap-3">
        {d.can.open && (
          <>
            {/* Plain links, never prefetched: each opening is an audited access. */}
            <a href={`${href}?view=1`} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")}>
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              فتح
            </a>
            <a href={href} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")}>
              <Download className="h-4 w-4" aria-hidden="true" />
              تنزيل
            </a>
          </>
        )}
        {d.can.review && (
          <>
            <ActionForm
              action={verifyDocumentAction.bind(null, memberId, d.id)}
              submitLabel="توثيق الوثيقة"
              success="وُثّقت الوثيقة."
              confirm="هل فتحت الوثيقة وتأكّدت من أنها صحيحة وتخصّ هذا العضو؟"
              className="contents"
            />
            <Disclosure label="رفض الوثيقة" variant="danger">
              <ActionForm action={rejectDocumentAction.bind(null, memberId, d.id)} submitLabel="رفض" variant="danger" success="رُفضت الوثيقة.">
                <Field label="سبب الرفض">
                  <textarea name="note" required maxLength={1000} rows={2} className={inputClass} />
                </Field>
              </ActionForm>
            </Disclosure>
          </>
        )}
        {d.can.reviewBlocked === "FOUR_EYES" && <p className="text-sm text-gray-500">رفعتَ هذه الوثيقة: يتحقّق منها شخص آخر.</p>}
        {d.can.replace && (
          <Disclosure label="استبدال بنسخة أحدث">
            <DocumentUploadForm
              start={start}
              finish={finish}
              categories={[d.category]}
              classes={uploadClasses}
              replaces={{
                id: d.id,
                category: d.category,
                // At least as sensitive as the document, and as its field is now.
                sensitivity: d.field && classRank(d.field.least) > classRank(d.sensitivity) ? d.field.least : d.sensitivity,
                fieldLabel: d.field?.label ?? null,
                recordLabel: d.record ? `${DOCUMENT_CATEGORY_LABELS[d.category]} — ${RECORD_KIND_LABEL[d.record.kind]}: ${d.record.label}` : null,
              }}
            />
          </Disclosure>
        )}
        {d.can.withdraw && (
          <Disclosure label="سحب الوثيقة" variant="danger">
            <ActionForm
              action={withdrawDocumentAction.bind(null, memberId, d.id)}
              submitLabel="سحب الوثيقة وحذف ملفّها"
              variant="danger"
              success="سُحبت الوثيقة وحُذف ملفّها."
              confirm="سيُحذف الملف نهائيًا من التخزين، ويبقى سجلّ الوثيقة مع السبب. متابعة؟"
            >
              <p className="text-sm text-gray-600">للوثيقة المرفوعة خطأً (عضو آخر، ملف غير صحيح). الوثيقة الموثّقة لا تُسحب.</p>
              <Field label="السبب">
                <input name="reason" required maxLength={500} className={inputClass} />
              </Field>
            </ActionForm>
          </Disclosure>
        )}
      </div>
    </li>
  );
}
