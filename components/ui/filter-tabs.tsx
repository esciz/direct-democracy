import Link from "next/link";

type FilterTab = {
  label: string;
  href: string;
  active: boolean;
};

type FilterTabsProps = {
  tabs: FilterTab[];
  navigation?: "client" | "document";
};

export function FilterTabs({ tabs, navigation = "client" }: FilterTabsProps) {
  return (
    <div className="dd-filter-tabs">
      {tabs.map((tab) => {
        return navigation === "document" ? (
          <a key={tab.href} href={tab.href} aria-current={tab.active ? "page" : undefined}>{tab.label}</a>
        ) : (
          <Link key={tab.href} href={tab.href} scroll={false} aria-current={tab.active ? "page" : undefined}>{tab.label}</Link>
        );
      })}
    </div>
  );
}
