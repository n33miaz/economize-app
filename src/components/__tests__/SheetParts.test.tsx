import React from "react";
import { ActivityIndicator } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";

import { SheetSubmitButton } from "../SheetParts";

it("ocupado: o botão troca o texto pelo indicador e ignora o toque", () => {
  const onPress = jest.fn();
  const { getByLabelText, queryByText, UNSAFE_getByType } = render(
    <SheetSubmitButton label="Guardar o teto" text="Guardar" busy onPress={onPress} />,
  );

  fireEvent.press(getByLabelText("Guardar o teto"));

  expect(onPress).not.toHaveBeenCalled();
  expect(getByLabelText("Guardar o teto").props.accessibilityState.disabled).toBe(true);
  expect(queryByText("Guardar")).toBeNull();
  expect(UNSAFE_getByType(ActivityIndicator)).toBeTruthy();
});
