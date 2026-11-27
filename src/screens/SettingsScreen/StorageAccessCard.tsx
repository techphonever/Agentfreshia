import React, {useCallback, useEffect, useState} from 'react';
import {AppState, StyleProp, StyleSheet, View, ViewStyle} from 'react-native';
import {Button, Card, Text} from 'react-native-paper';

import {hasAllFilesAccess, requestAllFilesAccess} from '../../utils/fileAccess';

type Props = {
  style?: StyleProp<ViewStyle>;
};

export const StorageAccessCard: React.FC<Props> = ({style}) => {
  const [granted, setGranted] = useState<boolean | null>(null);

  const refresh = useCallback(async () => {
    setGranted(await hasAllFilesAccess());
  }, []);

  useEffect(() => {
    refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        refresh();
      }
    });
    return () => subscription.remove();
  }, [refresh]);

  return (
    <Card elevation={0} style={style}>
      <Card.Title title="Acceso a archivos" />
      <Card.Content>
        <Text variant="bodyMedium">
          TechPhoneIA necesita acceso a todas las carpetas para que el agente
          pueda leer y escribir tus archivos del móvil.
        </Text>
        <View style={styles.spacer}>
          <Text variant="bodySmall">
            Estado:{' '}
            {granted === null
              ? 'comprobando…'
              : granted
                ? 'concedido'
                : 'no concedido'}
          </Text>
        </View>
        <Button
          mode="contained"
          style={styles.spacer}
          onPress={async () => {
            await requestAllFilesAccess();
          }}>
          Abrir ajustes de acceso
        </Button>
      </Card.Content>
    </Card>
  );
};

const styles = StyleSheet.create({
  spacer: {marginTop: 12},
});
