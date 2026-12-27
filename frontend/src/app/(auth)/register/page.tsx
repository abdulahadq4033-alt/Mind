import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth-forms";

export const metadata: Metadata = {
  title: "Create account — Mind",
};

export default function RegisterPage() {
  return <RegisterForm />;
}
