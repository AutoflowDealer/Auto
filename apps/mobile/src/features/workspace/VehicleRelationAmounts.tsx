import { Text, View } from "react-native";
import { useLocale } from "../../providers/LocaleProvider";
import { money } from "./modules/moduleShared";
import { useStyles } from "./modules/moduleStyles";

// Money on the vehicle detail rows. `vehicles.getRelations` carries an amount only for a role that may
// read it (SCRUM-1242), so an absent value renders nothing. `money()` would print it as zero.

export function RelationAmount({ value }: { value: number | undefined }) {
  const { locale } = useLocale();
  const styles = useStyles();
  if (value === undefined) return null;
  return <Text style={styles.detailAmountText}>{money(value, locale)}</Text>;
}

export function ExpenseTotalRow({ expenses }: { expenses: ReadonlyArray<{ amount?: number }> }) {
  const { locale } = useLocale();
  const styles = useStyles();
  const amounts = expenses.flatMap((expense) => (expense.amount === undefined ? [] : [expense.amount]));
  if (amounts.length !== expenses.length) return null;
  return (
    <View style={styles.detailTotalRow}>
      <Text style={styles.detailAmountText}>{locale === "ar" ? "إجمالي المصاريف" : "Total expenses"}</Text>
      <Text style={styles.detailAmountText}>{money(amounts.reduce((sum, amount) => sum + amount, 0), locale)}</Text>
    </View>
  );
}

export function WorkTaskCost({ partsCost, laborCost }: { partsCost: number | undefined; laborCost: number | undefined }) {
  const { locale } = useLocale();
  if (partsCost === undefined || laborCost === undefined) return null;
  return <Text>{` · ${money(partsCost + laborCost, locale)}`}</Text>;
}
