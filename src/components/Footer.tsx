export function Footer() {
  return (
    <footer className="w-full bg-[#FFFFFF]">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 pb-8 border-b border-[#E7E9EF]">
          <div className="sm:col-span-2 lg:col-span-1">
            <a
              href="#top"
              className="font-display text-base font-bold tracking-[0.05em] text-[#17191F]"
            >
              PROWIDER
            </a>
            <p className="mt-2.5 text-[13px] leading-relaxed text-[#687386] max-w-[30ch]">
              Lead generation and deterministic three-provider distribution built for operational
              clarity and fair allocation.
            </p>
          </div>

          <div>
            <h3 className="text-[13px] font-semibold text-[#17191F] mb-3">Platform</h3>
            <ul className="space-y-2 text-[13px] text-[#687386]">
              <li>
                <a href="#features" className="hover:text-[#17191F] transition-colors duration-150">
                  Features
                </a>
              </li>
              <li>
                <a href="#how-it-works" className="hover:text-[#17191F] transition-colors duration-150">
                  How It Works
                </a>
              </li>
              <li>
                <a href="#allocation-rules" className="hover:text-[#17191F] transition-colors duration-150">
                  Allocation Rules
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-[13px] font-semibold text-[#17191F] mb-3">Workspaces</h3>
            <ul className="space-y-2 text-[13px] text-[#687386]">
              <li>
                <a href="#request-service" className="hover:text-[#17191F] transition-colors duration-150">
                  Customer Enquiries
                </a>
              </li>
              <li>
                <a href="#roles" className="hover:text-[#17191F] transition-colors duration-150">
                  Provider Portal
                </a>
              </li>
              <li>
                <a href="#roles" className="hover:text-[#17191F] transition-colors duration-150">
                  Admin Operations
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-[13px] font-semibold text-[#17191F] mb-3">Safeguards</h3>
            <ul className="space-y-2 text-[13px] text-[#687386]">
              <li>Duplicate Enquiry Blocking</li>
              <li>Monthly Quota Enforcement</li>
              <li>Webhook Signature Readiness</li>
            </ul>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-[#929AAA]">
          <p>© 2026 PROWIDER. All rights reserved.</p>
          <p>Lead distribution landing page · Frontend preview</p>
        </div>
      </div>
    </footer>
  );
}
