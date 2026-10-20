import PhoneApp from "@/components/phone";

export const metadata = { title: "Farmer's phone · Kahawa" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  return <PhoneApp embed={"embed" in sp} />;
}
