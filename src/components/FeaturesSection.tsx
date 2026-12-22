import {
  BarChart3,
  Lock,
  MapPin,
  RefreshCw,
  Scale,
  Target,
  type LucideIcon,
} from 'lucide-react';
import {
  FEATURES,
  SERVICE_RULES,
  type FeatureIconKey,
  type ServiceId,
} from '../data/platformData';

const FEATURE_ICONS: Record<FeatureIconKey, LucideIcon> = {
  target: Target,
  'map-pin': MapPin,
  scale: Scale,
  'refresh-cw': RefreshCw,
  lock: Lock,
  'bar-chart': BarChart3,
};

interface FeaturesSectionProps {
  onSelectService: (serviceId: ServiceId) => void;
}

export function FeaturesSection({ onSelectService }: FeaturesSectionProps) {
  return (
    <section id="features" className="w-full bg-[#FFFFFF] border-b border-[#E7E9EF] scroll-mt-16">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-14 sm:py-16 lg:py-20">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 mb-10">
          <div className="max-w-2xl">
            <p className="text-[13px] font-semibold text-[#5558E8] mb-2">Platform capabilities</p>
            <h2 className="font-display text-[clamp(1.625rem,2.6vw,2.125rem)] font-bold leading-[1.16] tracking-[-0.02em] text-[#17191F] text-balance">
              Engineered for reliable, auditable lead distribution
            </h2>
          </div>
          <p className="text-sm text-[#687386] max-w-[44ch] leading-relaxed">
            One deterministic rule layer governs eligibility, service areas, monthly quotas, and
            replacements across every role.
          </p>
        </div>

        <div className="rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 overflow-hidden">
          {FEATURES.map((feature, index) => {
            const Icon = FEATURE_ICONS[feature.icon];
            return (
              <article
                key={feature.title}
                className={`p-5 sm:p-6 flex flex-col justify-between bg-[#FFFFFF] hover:bg-[#F7F8FA] transition-colors duration-150 border-b border-[#E7E9EF] ${
                  index >= 3 ? 'lg:border-b-0' : ''
                } ${index >= 4 ? 'md:border-b-0' : ''} ${
                  index === 5 ? 'border-b-0' : ''
                } ${index % 2 === 1 ? 'md:border-l md:border-[#E7E9EF] lg:border-l-0' : ''} ${
                  index % 3 !== 0 ? 'lg:border-l lg:border-[#E7E9EF]' : ''
                }`}
              >
                <div>
                  <Icon
                    className="w-[18px] h-[18px] text-[#687386] mb-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                <h3 className="font-display text-[15px] font-semibold text-[#17191F] leading-snug mb-2">
                  {feature.title}
                </h3>
                <p className="text-[13px] sm:text-sm leading-relaxed text-[#687386]">
                  {feature.description}
                </p>
              </div>

                <p className="mt-5 pt-3 border-t border-[#F1F3F7] text-xs font-medium text-[#929AAA]">
                  {feature.meta}
                </p>
              </article>
            );
          })}
        </div>

        <div id="allocation-rules" className="mt-14 scroll-mt-24">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-5">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#17191F]">
                Service Distribution Rules
              </h3>
              <p className="text-[13px] text-[#687386] mt-0.5">
                Every service maps to mandatory partners and a fair rotating optional pool.
              </p>
            </div>
            <span className="text-xs text-[#929AAA]">
              Default quota: 10 leads / provider / month
            </span>
          </div>

          <div className="hidden md:block rounded-lg border border-[#E7E9EF] overflow-hidden bg-[#FFFFFF]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F7F8FA] border-b border-[#E7E9EF] text-[11px] font-semibold text-[#687386] uppercase tracking-[0.04em]">
                  <th className="py-3 px-5">Service</th>
                  <th className="py-3 px-5">Category</th>
                  <th className="py-3 px-5">Mandatory</th>
                  <th className="py-3 px-5">Optional Rotation</th>
                  <th className="py-3 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E9EF] text-[13px]">
                {SERVICE_RULES.map((rule) => (
                  <tr key={rule.id} className="hover:bg-[#F7F8FA] transition-colors duration-150">
                    <td className="py-3.5 px-5 font-semibold text-[#17191F] whitespace-nowrap">
                      {rule.label}
                    </td>
                    <td className="py-3.5 px-5 text-[#687386] whitespace-nowrap">
                      {rule.category}
                    </td>
                    <td className="py-3.5 px-5 font-medium text-[#17191F] whitespace-nowrap">
                      {rule.mandatoryLabel}
                    </td>
                    <td className="py-3.5 px-5 text-[#687386]">
                      {rule.optionalLabel}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectService(rule.id)}
                        className="inline-flex items-center justify-center h-8 px-3 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#EEF0FD] hover:border-[#C9CCF6] hover:text-[#5558E8] text-xs font-semibold text-[#17191F] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5558E8]"
                      >
                        Request {rule.label}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="md:hidden space-y-3">
            {SERVICE_RULES.map((rule) => (
              <div
                key={rule.id}
                className="rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] p-4"
              >
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div>
                    <h4 className="font-display text-[15px] font-semibold text-[#17191F]">
                      {rule.label}
                    </h4>
                    <p className="text-xs text-[#687386]">{rule.category}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectService(rule.id)}
                    className="inline-flex items-center justify-center min-h-[36px] px-3 rounded-md border border-[#E7E9EF] bg-[#F7F8FA] text-xs font-semibold text-[#17191F] hover:bg-[#EEF0FD] hover:text-[#5558E8] transition-colors duration-150 whitespace-nowrap"
                  >
                    Select
                  </button>
                </div>
                <dl className="grid grid-cols-2 gap-3 pt-3 border-t border-[#F1F3F7] text-xs">
                  <div>
                    <dt className="text-[#929AAA] font-medium">Mandatory</dt>
                    <dd className="text-[#17191F] font-semibold mt-0.5">{rule.mandatoryLabel}</dd>
                  </div>
                  <div>
                    <dt className="text-[#929AAA] font-medium">Optional Pool</dt>
                    <dd className="text-[#687386] mt-0.5">{rule.optionalLabel}</dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
