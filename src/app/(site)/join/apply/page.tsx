import { Phone } from "lucide-react";
import Link from "next/link";
import { FaWhatsapp } from "react-icons/fa";
import PageHeader from "@/components/ui/PageHeader";
import { getContactLinks } from "@/lib/contact";
import { getSiteSettings } from "@/lib/data";
import { issueFormToken, JOIN_FORM_PURPOSE } from "@/lib/form-token";
import { pageMetadata } from "@/lib/seo";
import { getJoinFormLookups, getPublicJoinSettings } from "@/modules/registry";
import { beirutToday } from "@/modules/registry/activities";
import { DECLARATION_TEXT, MAX_CHILDREN } from "@/modules/registry/join-rules";
import JoinForm from "./JoinForm";

// The form's state (open or closed) and its signed time are read on every visit.
export const dynamic = "force-dynamic";

export const metadata = pageMetadata({
  title: "طلب الانتساب",
  description: "قدّموا طلب الانتساب إلى فوج روضة الفيحاء في طرابلس، وتتواصل معكم أمانة سرّ الفوج.",
  path: "/join/apply",
});

const WHATSAPP_GREETING = "مرحبًا، أودّ الاستفسار عن الانتساب إلى فوج روضة الفيحاء.";

export default async function JoinApplyPage() {
  const [join, settings] = await Promise.all([getPublicJoinSettings(), getSiteSettings()]);
  const { phone, whatsappHref, telHref } = getContactLinks(settings.contactPhone);
  const whatsappJoinHref = `${whatsappHref}?text=${encodeURIComponent(WHATSAPP_GREETING)}`;

  if (!join.isOpen) {
    return (
      <>
        <PageHeader title="طلب الانتساب" path="/join/apply" />
        <section className="bg-white py-12 sm:py-16">
          <div className="mx-auto max-w-2xl px-5 text-center sm:px-8">
            <div className="rounded-2xl border border-brand-purple/10 bg-brand-cream px-6 py-8 sm:px-8">
              <h2 className="font-display text-xl font-bold text-brand-ink sm:text-2xl">الطلب عبر الموقع غير متاح الآن</h2>
              <p className="mx-auto mt-3 max-w-xl whitespace-pre-line text-sm leading-7 text-brand-ink/70 sm:text-base">
                {join.closedMessage.trim() || "للانتساب إلى الفوج، تواصلوا معنا عبر واتساب أو بالهاتف، ويسعدنا الردّ على أسئلتكم."}
              </p>
              <div className="mx-auto mt-6 flex max-w-md flex-col items-stretch gap-3 sm:max-w-none sm:flex-row sm:justify-center">
                <a href={whatsappJoinHref} target="_blank" rel="noopener noreferrer" className="btn-purple">
                  <FaWhatsapp className="h-[18px] w-[18px]" aria-hidden="true" />
                  تواصلوا معنا عبر واتساب
                </a>
                <a
                  href={telHref}
                  className="btn border border-brand-purple/20 bg-white text-brand-purple hover:border-brand-purple/40 hover:bg-brand-purple-tint"
                >
                  <Phone className="h-4 w-4" aria-hidden="true" />
                  <span dir="ltr" className="font-semibold text-brand-ink/70">
                    {phone}
                  </span>
                </a>
              </div>
            </div>
            <Link href="/join" className="mt-6 inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-purple hover:underline">
              معلومات الانتساب والمواعيد
            </Link>
          </div>
        </section>
      </>
    );
  }

  const lookups = await getJoinFormLookups();
  return (
    <>
      <PageHeader
        title="طلب الانتساب"
        subtitle="ثلاث خطوات قصيرة، ثمّ تتواصل معكم أمانة سرّ الفوج لترتيب الخطوات التالية."
        path="/join/apply"
      />
      <section className="bg-brand-cream py-10 sm:py-14">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <JoinForm
            token={issueFormToken(JOIN_FORM_PURPOSE)}
            governorates={lookups.governorates}
            today={beirutToday().toISOString().slice(0, 10)}
            maxChildren={MAX_CHILDREN}
            declaration={DECLARATION_TEXT}
            replyDays={join.replyDays}
            whatsappHref={whatsappJoinHref}
            telHref={telHref}
            phone={phone}
          />
        </div>
      </section>
    </>
  );
}
