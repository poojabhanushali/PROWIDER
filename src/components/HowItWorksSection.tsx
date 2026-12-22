import { HOW_IT_WORKS_STEPS } from '../data/platformData';

export function HowItWorksSection() {
  return (
    <section id="how-it-works" className="w-full bg-[#F7F8FA] border-b border-[#E7E9EF] scroll-mt-16">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-14 sm:py-16 lg:py-20">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 mb-10">
          <div className="max-w-2xl">
            <p className="text-[13px] font-semibold text-[#5558E8] mb-2">How it works</p>
            <h2 className="font-display text-[clamp(1.625rem,2.6vw,2.125rem)] font-bold leading-[1.16] tracking-[-0.02em] text-[#17191F] text-balance">
              From enquiry intake to assigned lead in three steps
            </h2>
          </div>
          <p className="text-sm text-[#687386] max-w-[44ch] leading-relaxed">
            Every customer request moves through the same validated, repeatable distribution pipeline.
          </p>
        </div>

        <ol className="grid grid-cols-1 lg:grid-cols-3 gap-8 lg:gap-10">
          {HOW_IT_WORKS_STEPS.map((step) => (
            <li
              key={step.number}
              className="border-t-2 border-[#E7E9EF] pt-5 flex flex-col justify-between"
            >
              <div>
                <p className="font-display text-xs font-bold tabular-nums text-[#5558E8] tracking-[0.04em] mb-3.5">
                  STEP {step.number}
                </p>

                <h3 className="font-display text-[17px] font-semibold text-[#17191F] leading-snug mb-2">
                  {step.title}
                </h3>
                <p className="text-sm leading-relaxed text-[#687386]">
                  {step.description}
                </p>
              </div>

              <p className="mt-5 pt-3 border-t border-[#E7E9EF] text-xs font-medium text-[#16865B]">
                Outcome: {step.output}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
