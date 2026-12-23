import { mount, View } from "nsh";
import { Window } from "nsh/desktop";
import { applyTheme, Text, windowProps } from "xshell-ui";

// DSH blue: the product colour, on whichever theme the platform gets.
applyTheme(undefined, {
  accent: { light: "oklch(0.5915 0.2202 269.602)", dark: "oklch(0.6938 0.1604 272.175)" },
});

function App() {
  return (
    <View class="flex-1 items-center justify-center gap-2 bg-background p-6">
      <Text role="headline" headingLevel={1}>
        DSH Shell
      </Text>
      <Text tone="muted">Not connected to a server</Text>
      <Text role="caption" tone="muted">
        Built on DeepSeek Harness. Not an official DeepSeek product.
      </Text>
    </View>
  );
}

mount(() => (
  <Window id="main" {...windowProps()}>
    <App />
  </Window>
));
