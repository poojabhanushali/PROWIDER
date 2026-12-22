import { Check } from 'lucide-react';
import { PLATFORM_ROLES } from '../data/platformData';

export function RolesSection() {
  return (
    <section id="roles" className="w-full bg-[#FFFFFF] border-b border-[#E7E9EF] scroll-mt-16">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-14 sm:py-16 lg:py-20">
        <div className="max-w-2xl mb-10">
          <p className="text-[13px] font-semibold text-[#5558E8] mb-2">Role architecture</p>
          <h2 className="font-display text-[clamp(1.625rem,2.6vw,2.125rem)] font-bold leading-[1.16] tracking-[-0.02em] text-[#17191F] text-balance mb-2.5">
            Dedicated experiences for customers, providers, and admins
          </h2>
          <p className="text-sm sm:text-[15px] text-[#687386] leading-relaxed">
            Strict boundaries keep public enquiries effortless while protecting provider lead
            records and administrative operations.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 md:gap-0 md:divide-x md:divide-[#E7E9EF]">
          {PLATFORM_ROLES.map((role, index) => (
            <div
              key={role.name}
              className={`flex flex-col ${
                index === 0 ? 'md:pr-8' : index === 1 ? 'md:px-8' : 'md:pl-8'
              } ${index !== 0 ? 'pt-8 md:pt-0 border-t border-[#E7E9EF] md:border-t-0' : ''}`}
            >
              <div className="flex items-baseline gap-2 mb-2">
                <h3 className="font-display text-base font-semibold text-[#17191F]">
                  {role.name}
                </h3>
                <span className="text-xs text-[#929AAA]">· {role.audience}</span>
              </div>

              <p className="text-[13px] sm:text-sm text-[#687386] leading-relaxed mb-4">
                {role.summary}
              </p>

              <ul className="space-y-2.5 text-[13px]">
                {role.capabilities.map((item) => (
                  <li key={item} className="flex items-start gap-2 leading-snug">
                    <Check
                      className="w-4 h-4 text-[#687386] shrink-0 mt-0.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="text-[#687386]">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
