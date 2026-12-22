import { Check, Minus, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import {
  PLATFORM_SPECS,
  SERVICE_RULES,
  selectAssignedProviderIds,
  type ServiceId,
} from '../data/platformData';

export function HeroSection() {
  const [selectedServiceId, setSelectedServiceId] = useState<ServiceId>('service-1');
  const [rotationOffsets, setRotationOffsets] = useState<Record<ServiceId, number>>({
    'service-1': 0,
    'service-2': 0,
    'service-3': 0,
  });

  const activeRule = SERVICE_RULES.find((rule) => rule.id === selectedServiceId) ?? SERVICE_RULES[0];
  const currentOffset = rotationOffsets[activeRule.id];
  const assignedIds = selectAssignedProviderIds(activeRule, currentOffset);
  const rotationStep = Math.floor(currentOffset / activeRule.optionalPickCount) + 1;

  function handleRotate() {
    setRotationOffsets((prev) => ({
      ...prev,
      [activeRule.id]:
        (prev[activeRule.id] + activeRule.optionalPickCount) % activeRule.optionalPoolIds.length,
    }));
  }

  function handleResetRotation() {
    setRotationOffsets((prev) => ({
      ...prev,
      [activeRule.id]: 0,
    }));
  }

  return (
    <section id="top" className="w-full bg-[#F7F8FA] border-b border-[#E7E9EF]">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 pt-10 pb-8 sm:pt-14 sm:pb-10 lg:pt-16 lg:pb-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-[13px] font-semibold text-[#5558E8] mb-3">
              Lead generation and automatic distribution
            </p>

            <h1 className="font-display text-[clamp(2rem,3.9vw,3.125rem)] font-bold leading-[1.1] tracking-[-0.025em] text-[#17191F] text-balance mb-4">
              Route every customer enquiry to three eligible providers, automatically.
            </h1>

            <p className="text-[15px] sm:text-base leading-relaxed text-[#687386] max-w-[56ch] mb-6">
              PROWIDER validates incoming leads against service eligibility, normalized city
              coverage, verification state, and monthly quotas—then assigns mandatory and
              round-robin providers with complete lifecycle tracking.
            </p>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-7">
              <a
                href="#request-service"
                className="inline-flex items-center justify-center min-h-[44px] sm:min-h-[40px] rounded-md bg-[#5558E8] hover:bg-[#4548CF] active:bg-[#3B3EB8] text-[#FFFFFF] px-5 text-sm font-semibold transition-colors duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5558E8]"
              >
                Request Service
              </a>
              <a
                href="#how-it-works"
                className="inline-flex items-center justify-center min-h-[44px] sm:min-h-[40px] rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-[#17191F] px-5 text-sm font-semibold transition-colors duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5558E8]"
              >
                See How It Works
              </a>
            </div>

            <div className="pt-5 border-t border-[#E7E9EF] flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-[#687386]">
              <span>Verified providers only</span>
              <span aria-hidden="true" className="text-[#929AAA]">·</span>
              <span>City-level matching</span>
              <span aria-hidden="true" className="text-[#929AAA]">·</span>
              <span>Duplicate protection</span>
            </div>
          </div>

          <div className="lg:col-span-6 flex">
            <div className="w-full rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] overflow-hidden flex flex-col">
              <div className="px-4 sm:px-5 py-3.5 border-b border-[#E7E9EF] bg-[#FFFFFF] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-[15px] font-semibold text-[#17191F]">
                    Allocation Engine Preview
                  </h2>
                  <p className="text-xs text-[#687386]">
                    City: Surat · Monthly quota: 10 leads
                  </p>
                </div>

                <div
                  role="tablist"
                  aria-label="Preview service allocation rules"
                  className="inline-flex items-center gap-0.5 p-0.5 rounded-md bg-[#F1F3F7] border border-[#E7E9EF]"
                >
                  {SERVICE_RULES.map((rule) => {
                    const isActive = rule.id === selectedServiceId;
                    return (
                      <button
                        key={rule.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setSelectedServiceId(rule.id)}
                        className={`px-2.5 h-7 text-xs font-semibold rounded transition-colors duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#5558E8] ${
                          isActive
                            ? 'bg-[#FFFFFF] text-[#17191F] border border-[#E7E9EF]'
                            : 'text-[#687386] hover:text-[#17191F] border border-transparent'
                        }`}
                      >
                        {rule.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="px-4 sm:px-5 py-3 bg-[#F7F8FA] border-b border-[#E7E9EF] text-[13px] text-[#687386]">
                {activeRule.summary}
              </div>

              <div className="flex-1 divide-y divide-[#E7E9EF]">
                {activeRule.providers.map((provider) => {
                  const isAssigned = assignedIds.includes(provider.id);
                  const fillPercent = Math.round((provider.usedQuota / provider.monthlyQuota) * 100);
                  return (
                    <div
                      key={provider.id}
                      className={`px-4 sm:px-5 py-2.5 flex items-center justify-between gap-4 transition-colors duration-150 ${
                        isAssigned ? 'bg-[#EEF0FD]' : 'bg-[#FFFFFF] hover:bg-[#F7F8FA]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          {isAssigned ? (
                            <Check className="w-4 h-4 text-[#5558E8] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          ) : (
                            <Minus className="w-4 h-4 text-[#C5CBD6] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          )}
                          <span className="text-[13px] font-semibold text-[#17191F] truncate">
                            {provider.name}
                          </span>
                          <span className="text-xs text-[#687386] whitespace-nowrap shrink-0">
                            · {provider.role}
                          </span>
                        </div>
                        <p className="text-xs text-[#687386] pl-5 truncate mt-0.5">
                          {provider.cityCoverage}
                        </p>
                      </div>

                      <div className="w-[104px] sm:w-[128px] shrink-0">
                        <div className="flex items-center justify-between text-[11px] font-medium tabular-nums mb-1">
                          <span className={isAssigned ? 'text-[#5558E8]' : 'text-[#687386]'}>
                            {isAssigned ? 'Assigned' : 'Queued'}
                          </span>
                          <span className="text-[#17191F]">
                            {provider.usedQuota}/{provider.monthlyQuota}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#E7E9EF] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-150 ${
                              isAssigned ? 'bg-[#5558E8]' : 'bg-[#929AAA]'
                            }`}
                            style={{ width: `${fillPercent}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="px-4 sm:px-5 py-3 bg-[#F7F8FA] border-t border-[#E7E9EF] flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-[#687386] tabular-nums">
                  Active recipients: <strong className="text-[#17191F] font-semibold">{assignedIds.length}</strong>
                  {' · '}
                  Rotation #{rotationStep}
                </span>

                <div className="flex items-center gap-2">
                  {currentOffset !== 0 && (
                    <button
                      type="button"
                      onClick={handleResetRotation}
                      className="inline-flex items-center justify-center h-8 px-2.5 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-medium text-[#687386] hover:text-[#17191F] transition-colors duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5558E8]"
                    >
                      Reset
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleRotate}
                    className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#17191F] transition-colors duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5558E8]"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#687386]" strokeWidth={1.75} aria-hidden="true" />
                    <span>Next Rotation</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-8 sm:mt-10 rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E7E9EF] overflow-hidden">
          {PLATFORM_SPECS.map((spec, index) => (
            <div
              key={spec.label}
              className={`px-4 py-4 sm:px-5 ${
                index % 2 === 1 ? 'border-l border-[#E7E9EF] lg:border-l-0' : ''
              }`}
            >
              <p className="text-xs font-medium text-[#687386]">{spec.label}</p>
              <p className="font-display text-lg sm:text-xl font-bold text-[#17191F] tabular-nums mt-1">
                {spec.value}
              </p>
              <p className="text-xs text-[#929AAA] mt-0.5">{spec.note}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
