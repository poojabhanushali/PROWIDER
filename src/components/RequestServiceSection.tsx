import { AlertCircle, Ban, CheckCircle2, Clock, Info, MapPin } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  AVAILABLE_CITIES,
  ENQUIRY_LIMITS,
  SERVICE_RULES,
  normalizeMobileNumber,
  validateEnquiryInput,
  type ServiceId,
} from '../data/platformData';
import {
  createAndAllocateLeadAsAdmin,
  submitPublicLead,
} from '../services/firestoreService';
import { useAuth } from './AuthContext';

interface RequestServiceSectionProps {
  selectedServiceId: ServiceId;
  onServiceChange: (serviceId: ServiceId) => void;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(
          new Error(
            'The request timed out before the server confirmed it. Check your connection and try again.'
          )
        ),
      ms
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

interface SubmissionReceipt {
  leadId: string;
  status: 'allocated' | 'pending_allocation' | 'submitted';
  customerName: string;
  city: string;
  serviceLabel: string;
  assignedProviders: string[];
  reason?: string;
  normalizedMobile: string;
}

export function RequestServiceSection({
  selectedServiceId,
  onServiceChange,
}: RequestServiceSectionProps) {
  const { isAdmin } = useAuth();
  const [customerName, setCustomerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [city, setCity] = useState('Surat');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedCount, setSubmittedCount] = useState(0);
  const [receipt, setReceipt] = useState<SubmissionReceipt | null>(null);

  const normalizedDigits = normalizeMobileNumber(mobile);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setReceipt(null);

    const validation = validateEnquiryInput({
      customerName,
      mobile,
      city,
      serviceId: selectedServiceId,
      description,
    });

    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    const { data } = validation;
    const rule = SERVICE_RULES.find((item) => item.id === data.serviceId) ?? SERVICE_RULES[0];
    setSubmitting(true);

    try {
      if (isAdmin) {
        const res = await createAndAllocateLeadAsAdmin({
          customerName: data.customerName,
          normalizedMobile: data.normalizedMobile,
          city: data.city,
          serviceId: data.serviceId,
          description: data.description,
          isTestRecord: false,
        });

        if (res.status === 'duplicate') {
          setError(
            res.reason ??
              'Duplicate enquiry blocked: this mobile number already submitted a request for the selected service.'
          );
          return;
        }

        const assignedNames = res.assignedProviderIds.map(
          (id) => rule.providers.find((provider) => provider.id === id)?.name ?? id
        );
        setSubmittedCount((prev) => prev + 1);
        setReceipt({
          leadId: res.leadId,
          status: res.status,
          customerName: data.customerName,
          city: data.city,
          serviceLabel: rule.label,
          assignedProviders: assignedNames,
          reason: res.reason,
          normalizedMobile: data.normalizedMobile,
        });
      } else {
        const res = await withTimeout(
          submitPublicLead({
            customerName: data.customerName,
            normalizedMobile: data.normalizedMobile,
            city: data.city,
            serviceId: data.serviceId,
            description: data.description,
          }),
          8000
        );

        if (res.duplicate) {
          setError(
            'Duplicate enquiry blocked: this mobile number already submitted a request for the selected service.'
          );
          return;
        }

        setSubmittedCount((prev) => prev + 1);
        setReceipt({
          leadId: res.leadId,
          status: 'submitted',
          customerName: data.customerName,
          city: data.city,
          serviceLabel: rule.label,
          assignedProviders: [],
          reason: 'Saved to Firestore and queued for deterministic 3-provider allocation.',
          normalizedMobile: data.normalizedMobile,
        });
      }

      setDescription('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save service request right now.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleReset() {
    setCustomerName('');
    setMobile('');
    setCity('Surat');
    setDescription('');
    setError(null);
    setReceipt(null);
  }

  const errorId = error ? 'enquiry-form-error' : undefined;

  return (
    <section
      id="request-service"
      className="w-full bg-[#F7F8FA] border-b border-[#E7E9EF] scroll-mt-16"
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-14 sm:py-16 lg:py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          <div className="lg:col-span-5">
            <p className="text-[13px] font-semibold text-[#5558E8] mb-2">Start an enquiry</p>
            <h2 className="font-display text-[clamp(1.625rem,2.6vw,2.125rem)] font-bold leading-[1.16] tracking-[-0.02em] text-[#17191F] text-balance mb-3">
              Submit a service request
            </h2>
            <p className="text-sm sm:text-[15px] text-[#687386] leading-relaxed mb-6">
              Customers submit once without picking providers. Enquiries are validated, checked for
              duplicates by mobile number and service, persisted to Firestore, and queued for
              deterministic 3-provider matching.
            </p>

            <div className="border-t border-[#E7E9EF] pt-5 space-y-3 text-[13px] text-[#687386]">
              <p className="flex items-start gap-2.5">
                <Ban className="w-4 h-4 text-[#687386] shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Prevents duplicate requests for the same mobile number and service.</span>
              </p>
              <p className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#687386] shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Matches providers using normalized city and active service coverage.</span>
              </p>
              <p className="flex items-start gap-2.5">
                <Info className="w-4 h-4 text-[#687386] shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {isAdmin
                    ? 'Admin session active: submissions run atomic 3-provider allocation immediately.'
                    : 'Public requests persist safely as pending allocation until processed by an administrator.'}
                </span>
              </p>
            </div>
          </div>

          <div className="lg:col-span-7">
            <form
              onSubmit={handleSubmit}
              noValidate
              className="rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] p-5 sm:p-7"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
                <div>
                  <label
                    htmlFor="customer-name"
                    className="block text-[13px] font-semibold text-[#17191F] mb-1.5"
                  >
                    Customer Name
                  </label>
                  <input
                    id="customer-name"
                    type="text"
                    required
                    minLength={ENQUIRY_LIMITS.NAME_MIN}
                    maxLength={ENQUIRY_LIMITS.NAME_MAX}
                    aria-invalid={Boolean(error)}
                    aria-describedby={errorId}
                    value={customerName}
                    onChange={(event) => setCustomerName(event.target.value)}
                    placeholder="Ananya Patel"
                    className="w-full h-11 sm:h-10 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-3 text-sm text-[#17191F] placeholder:text-[#929AAA] focus:border-[#5558E8] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#5558E8]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="mobile-number"
                      className="block text-[13px] font-semibold text-[#17191F]"
                    >
                      Mobile Number
                    </label>
                    {normalizedDigits.length > 0 && (
                      <span
                        className={`text-[11px] tabular-nums ${
                          normalizedDigits.length === 10 ? 'text-[#16865B]' : 'text-[#929AAA]'
                        }`}
                      >
                        {normalizedDigits.length}/10 digits
                      </span>
                    )}
                  </div>
                  <input
                    id="mobile-number"
                    type="tel"
                    inputMode="numeric"
                    required
                    maxLength={ENQUIRY_LIMITS.MOBILE_MAX_RAW}
                    aria-invalid={Boolean(error)}
                    aria-describedby={errorId}
                    value={mobile}
                    onChange={(event) => setMobile(event.target.value)}
                    placeholder="9876543210"
                    className="w-full h-11 sm:h-10 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-3 text-sm text-[#17191F] placeholder:text-[#929AAA] tabular-nums focus:border-[#5558E8] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#5558E8]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="city-select"
                    className="block text-[13px] font-semibold text-[#17191F] mb-1.5"
                  >
                    City
                  </label>
                  <select
                    id="city-select"
                    value={city}
                    onChange={(event) => setCity(event.target.value)}
                    className="w-full h-11 sm:h-10 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-3 text-sm text-[#17191F] focus:border-[#5558E8] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#5558E8]"
                  >
                    {AVAILABLE_CITIES.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="service-select"
                    className="block text-[13px] font-semibold text-[#17191F] mb-1.5"
                  >
                    Service
                  </label>
                  <select
                    id="service-select"
                    value={selectedServiceId}
                    onChange={(event) => onServiceChange(event.target.value as ServiceId)}
                    className="w-full h-11 sm:h-10 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-3 text-sm text-[#17191F] focus:border-[#5558E8] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#5558E8]"
                  >
                    {SERVICE_RULES.map((rule) => (
                      <option key={rule.id} value={rule.id}>
                        {rule.label} — {rule.category}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="mt-4 sm:mt-5">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="requirement-description"
                    className="block text-[13px] font-semibold text-[#17191F]"
                  >
                    Requirement Description
                  </label>
                  <span className="text-[11px] text-[#929AAA] tabular-nums">
                    {description.length}/{ENQUIRY_LIMITS.DESC_MAX}
                  </span>
                </div>
                <textarea
                  id="requirement-description"
                  rows={3}
                  required
                  minLength={ENQUIRY_LIMITS.DESC_MIN}
                  maxLength={ENQUIRY_LIMITS.DESC_MAX}
                  aria-invalid={Boolean(error)}
                  aria-describedby={errorId}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Share project scope, preferred timeline, or specific requirements..."
                  className="w-full rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-3 py-2.5 text-sm text-[#17191F] placeholder:text-[#929AAA] resize-y focus:border-[#5558E8] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#5558E8]"
                />
              </div>

              {error && (
                <div
                  id="enquiry-form-error"
                  role="alert"
                  className="mt-4 rounded-md border border-[#F2C6C6] bg-[#FDECEC] px-3.5 py-3 text-[13px] text-[#A53131] flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 text-[#D94B4B] shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              {receipt && receipt.status === 'allocated' && (
                <div
                  role="status"
                  className="mt-4 rounded-md border border-[#BFE3D2] bg-[#E8F5EF] px-3.5 py-3 text-[13px] text-[#116343] flex items-start gap-2.5"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#16865B] shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                  <div>
                    <p className="font-semibold mb-0.5">
                      Allocated {receipt.serviceLabel} lead for {receipt.customerName} ({receipt.city})
                    </p>
                    <p className="text-[#16865B]">
                      Assigned providers:{' '}
                      <strong className="font-semibold text-[#116343]">
                        {receipt.assignedProviders.join(', ')}
                      </strong>
                      {' · '}
                      <span className="tabular-nums">{receipt.leadId}</span>
                    </p>
                  </div>
                </div>
              )}

              {receipt && receipt.status === 'submitted' && (
                <div
                  role="status"
                  className="mt-4 rounded-md border border-[#BFE3D2] bg-[#E8F5EF] px-3.5 py-3 text-[13px] text-[#116343] flex items-start gap-2.5"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#16865B] shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                  <div>
                    <p className="font-semibold mb-0.5">
                      Request received for {receipt.customerName} ({receipt.city})
                    </p>
                    <p className="text-[#16865B]">
                      {receipt.reason}{' '}
                      <span className="tabular-nums font-medium text-[#116343]">ID: {receipt.leadId}</span>
                    </p>
                  </div>
                </div>
              )}

              {receipt && receipt.status === 'pending_allocation' && (
                <div
                  role="status"
                  className="mt-4 rounded-md border border-[#EED39B] bg-[#FDF4E3] px-3.5 py-3 text-[13px] text-[#845A10] flex items-start gap-2.5"
                >
                  <Clock className="w-4 h-4 text-[#D99A2B] shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                  <div>
                    <p className="font-semibold mb-0.5">
                      Pending Allocation — {receipt.serviceLabel} ({receipt.city})
                    </p>
                    <p>
                      {receipt.reason}{' '}
                      <span className="tabular-nums font-medium">ID: {receipt.leadId}</span>
                    </p>
                  </div>
                </div>
              )}

              <div className="mt-6 pt-4 border-t border-[#F1F3F7] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <span className="text-xs text-[#929AAA] tabular-nums">
                  Requests submitted this session: {submittedCount}
                </span>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleReset}
                    className="inline-flex items-center justify-center min-h-[40px] px-4 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-[13px] font-semibold text-[#687386] hover:text-[#17191F] transition-colors duration-150 whitespace-nowrap disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5558E8]"
                  >
                    Clear
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center min-h-[40px] px-5 rounded-md bg-[#5558E8] hover:bg-[#4548CF] active:bg-[#3B3EB8] text-[13px] font-semibold text-[#FFFFFF] transition-colors duration-150 whitespace-nowrap disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5558E8]"
                  >
                    {submitting ? 'Submitting...' : isAdmin ? 'Submit & Allocate' : 'Submit Request'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}
