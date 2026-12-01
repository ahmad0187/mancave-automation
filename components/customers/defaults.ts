export type CustomerFormValues = {
  first_name: string;
  last_name: string;
  phone: string;
  whatsapp_number: string;
  whatsapp_same_as_phone: boolean;
  email: string;
  country: string;
  city: string;
  status: string;
  tags: string[];
  whatsapp_consent: string;
  email_consent: string;
  consent_source: string;
  consent_evidence: string;
};

export const emptyCustomer: CustomerFormValues = {
  first_name: "",
  last_name: "",
  phone: "",
  whatsapp_number: "",
  whatsapp_same_as_phone: true,
  email: "",
  country: "",
  city: "",
  status: "active",
  tags: [],
  whatsapp_consent: "unknown",
  email_consent: "unknown",
  consent_source: "",
  consent_evidence: "",
};

