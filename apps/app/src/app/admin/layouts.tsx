import { useMemo, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card, Chip, Field, Heading, Notice, Screen, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { colors } from '@/lib/theme';

type Bus = {
  id: string;
  busNumber: string;
  type: string;
  totalSeats: number;
  operator?: string;
  description?: string | null;
};
type Deck = 'LOWER' | 'UPPER';
type SeatType = 'SEATER' | 'SLEEPER';
type Orientation = 'VERTICAL' | 'HORIZONTAL';
type GenderRestriction = 'ANY' | 'FEMALE' | 'MALE';
type LayoutSeat = {
  seatNo: string;
  row: number;
  col: number;
  deck: Deck;
  type: SeatType;
  orientation: Orientation;
  addOn: number;
  genderRestriction: GenderRestriction;
  status: 'AVAILABLE' | 'LOCKED' | 'BOOKED';
};
type SavedLayout = {
  id: string;
  busNumber: string;
  operator: string;
  description: string;
  layoutId: string | null;
  rows: number;
  cols: number;
  seats: LayoutSeat[];
  decks: Deck[];
};
type SaveResponse = {
  bus: { id: string; busNumber: string; operator: string; description: string };
  layout: { id: string; rows: number; cols: number; decks: Deck[]; seats: LayoutSeat[] };
  vehicle: { id: string; name: string; totalDecks: number };
};

function seatKey(seat: Pick<LayoutSeat, 'deck' | 'row' | 'col'>) {
  return `${seat.deck}-${seat.row}-${seat.col}`;
}

function emptySeat(row: number, col: number, deck: Deck): LayoutSeat {
  const label = `${row + 1}${String.fromCharCode(65 + col)}${deck === 'UPPER' ? 'U' : ''}`;
  return {
    seatNo: label,
    row,
    col,
    deck,
    type: 'SEATER',
    orientation: 'VERTICAL',
    addOn: 0,
    genderRestriction: 'ANY',
    status: 'AVAILABLE',
  };
}

export default function AdminLayoutsScreen() {
  const { user, ready } = useAuth();
  const queryClient = useQueryClient();
  const optionsQuery = useQuery({
    queryKey: ['admin-layout-options'],
    queryFn: async () => {
      const [buses, savedLayouts] = await Promise.all([
        api<Bus[]>('/api/admin/buses'),
        api<SavedLayout[]>('/api/admin/bus'),
      ]);
      return { buses, savedLayouts };
    },
    enabled: ready && user?.role === 'ADMIN',
    staleTime: 30_000,
  });
  const buses = optionsQuery.data?.buses ?? [];
  const savedLayouts = optionsQuery.data?.savedLayouts ?? [];
  const configuredLayouts = savedLayouts.filter((layout) => Boolean(layout.layoutId));
  const [selectedBusId, setSelectedBusId] = useState('');
  const [rows, setRows] = useState('8');
  const [cols, setCols] = useState('5');
  const [decks, setDecks] = useState<Deck[]>(['LOWER']);
  const [activeDeck, setActiveDeck] = useState<Deck>('LOWER');
  const [seats, setSeats] = useState<LayoutSeat[]>([]);
  const [selectedSeatKey, setSelectedSeatKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingLayoutId, setDeletingLayoutId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const selectedBus = buses.find((bus) => bus.id === selectedBusId);
  const selectedSeat = useMemo(
    () => seats.find((seat) => seatKey(seat) === selectedSeatKey),
    [seats, selectedSeatKey],
  );
  const rowCount = Number(rows);
  const colCount = Number(cols);

  function selectBus(bus: Bus) {
    setSelectedBusId(bus.id);
    const saved = savedLayouts.find((layout) => layout.busNumber.trim().toLowerCase() === bus.busNumber.trim().toLowerCase());
    if (saved && saved.decks.length > 0 && saved.rows > 0 && saved.cols > 0) {
      setRows(String(saved.rows));
      setCols(String(saved.cols));
      setDecks(saved.decks);
      setSeats(saved.seats);
      setActiveDeck(saved.decks[0] ?? 'LOWER');
    } else {
      setRows('8');
      setCols('5');
      setDecks(['LOWER']);
      setSeats([]);
      setActiveDeck('LOWER');
    }
    setSelectedSeatKey(null);
    setError('');
    setSuccess('');
  }

  function resize(nextRows: string, nextCols: string) {
    setRows(nextRows);
    setCols(nextCols);
    const parsedRows = Number(nextRows);
    const parsedCols = Number(nextCols);
    if (parsedRows > 0 && parsedCols > 0) {
      setSeats((current) => current.filter((seat) => seat.row < parsedRows && seat.col < parsedCols));
    }
    setSelectedSeatKey(null);
  }

  function selectCell(row: number, col: number) {
    const key = `${activeDeck}-${row}-${col}`;
    const existing = seats.find((seat) => seatKey(seat) === key);
    if (existing) {
      setSelectedSeatKey(key);
      return;
    }
    setSeats((current) => [...current, emptySeat(row, col, activeDeck)]);
    setSelectedSeatKey(key);
  }

  function toggleDeck(deck: Deck) {
    if (decks.includes(deck)) {
      if (deck === 'LOWER' || decks.length === 1) return;
      const nextDecks = decks.filter((item) => item !== deck);
      setDecks(nextDecks);
      setSeats((current) => current.filter((seat) => seat.deck !== deck));
      if (activeDeck === deck) setActiveDeck(nextDecks[0]);
    } else {
      setDecks((current) => [...current, deck]);
      setActiveDeck(deck);
    }
    setSelectedSeatKey(null);
  }

  function updateSelected<K extends keyof LayoutSeat>(field: K, value: LayoutSeat[K]) {
    if (!selectedSeatKey) return;
    setSeats((current) => current.map((seat) => seatKey(seat) === selectedSeatKey ? { ...seat, [field]: value } : seat));
  }

  async function saveLayout() {
    if (!selectedBus) {
      setError('Add a bus before saving its seat layout.');
      return;
    }
    if (!Number.isInteger(rowCount) || rowCount < 1 || rowCount > 20 || !Number.isInteger(colCount) || colCount < 1 || colCount > 12) {
      setError('Grid size must be between 1–20 rows and 1–12 columns.');
      return;
    }
    if (seats.length === 0) {
      setError('Add at least one seat to the layout.');
      return;
    }
    const seatNumbers = seats.map((seat) => seat.seatNo.trim().toUpperCase());
    if (seatNumbers.some((seatNo) => !seatNo) || new Set(seatNumbers).size !== seatNumbers.length) {
      setError('Every seat needs a unique seat number across all decks.');
      return;
    }

    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const result = await api<SaveResponse>('/api/admin/bus', {
        method: 'POST',
        body: {
          busNumber: selectedBus.busNumber,
          operator: selectedBus.operator || 'Rajveer Travels',
          description: selectedBus.description || '',
          rows: rowCount,
          cols: colCount,
          decks,
          seats,
        },
      });
      const saved: SavedLayout = {
        id: result.bus.id,
        busNumber: result.bus.busNumber,
        operator: result.bus.operator,
        description: result.bus.description,
        layoutId: result.layout.id,
        rows: result.layout.rows,
        cols: result.layout.cols,
        seats: result.layout.seats,
        decks: result.layout.decks,
      };
      queryClient.setQueryData<{ buses: Bus[]; savedLayouts: SavedLayout[] }>(['admin-layout-options'], (current) => ({
        buses: current?.buses ?? buses,
        savedLayouts: [saved, ...(current?.savedLayouts ?? []).filter((item) => item.busNumber.toLowerCase() !== saved.busNumber.toLowerCase())],
      }));
      setSeats(result.layout.seats);
      setSuccess(`Seat layout saved for ${result.bus.busNumber}. It is now available when scheduling trips.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the seat layout.');
    } finally {
      setSaving(false);
    }
  }

  function deleteLayout(layout: SavedLayout) {
    Alert.alert(
      'Delete seat layout?',
      `The layout for ${layout.busNumber} will be removed from scheduling. Upcoming or in-progress trips must be removed first. Past trip and seat history will be preserved.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => void (async () => {
            setError('');
            setSuccess('');
            setDeletingLayoutId(layout.id);
            try {
              const result = await api<{ success: boolean; historyPreserved: boolean }>(`/api/admin/bus?busNumber=${encodeURIComponent(layout.busNumber)}`, { method: 'DELETE' });
              queryClient.setQueryData<{ buses: Bus[]; savedLayouts: SavedLayout[] }>(['admin-layout-options'], (current) => ({
                buses: current?.buses ?? buses,
                savedLayouts: (current?.savedLayouts ?? savedLayouts).filter((item) => item.id !== layout.id),
              }));
              if (selectedBus?.busNumber.trim().toLowerCase() === layout.busNumber.trim().toLowerCase()) {
                setSelectedBusId('');
                setSeats([]);
                setSelectedSeatKey(null);
              }
              setSuccess(result.historyPreserved
                ? `Layout deleted for ${layout.busNumber}. Existing trip and seat history was preserved.`
                : `Layout deleted for ${layout.busNumber}. The bus remains in your fleet.`);
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : 'Could not delete the seat layout.');
            } finally {
              setDeletingLayoutId(null);
            }
          })(),
        },
      ],
    );
  }

  if (!ready || optionsQuery.isLoading) return <Screen><Spinner /></Screen>;
  if (user?.role !== 'ADMIN') {
    return <Screen><Heading>Admin access required</Heading><Notice tone="error">Seat layouts can only be managed by administrator accounts.</Notice></Screen>;
  }

  return (
    <Screen onRefresh={() => void optionsQuery.refetch()} refreshing={optionsQuery.isRefetching}>
      <Text style={{ color: colors.brand700, fontSize: 12, fontWeight: '700', letterSpacing: 1.5 }}>FLEET OPERATIONS</Text>
      <Heading>Seat layouts</Heading>
      <Notice tone="info">Select a bus, then tap grid cells to add or edit seats. Saved layouts are shared with the website trip scheduler.</Notice>
      {optionsQuery.error ? <Notice tone="error">{optionsQuery.error instanceof Error ? optionsQuery.error.message : 'Could not load buses and saved layouts.'}</Notice> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      {success ? <Notice tone="success">{success}</Notice> : null}

      <Card>
        <Heading style={{ fontSize: 19 }}>Choose a bus</Heading>
        {buses.map((bus) => (
          <Pressable
            key={bus.id}
            onPress={() => selectBus(bus)}
            style={{ borderWidth: 1, borderColor: selectedBusId === bus.id ? colors.brand600 : colors.gray200, backgroundColor: selectedBusId === bus.id ? colors.brand50 : colors.white, borderRadius: 10, padding: 12 }}
          >
            <Text style={{ color: colors.gray950, fontWeight: '700' }}>{bus.busNumber}</Text>
            <Text style={{ color: colors.gray500, fontSize: 12 }}>{bus.type.replace(/_/g, ' ')} · {bus.totalSeats} bus seats</Text>
          </Pressable>
        ))}
        {buses.length === 0 ? <Notice tone="warn">Add a bus in Manage Buses before creating its layout.</Notice> : null}
      </Card>

      {selectedBus ? (
        <>
          <Card>
            <Heading style={{ fontSize: 19 }}>{selectedBus.busNumber} layout</Heading>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <Field label="Rows (1–20)" value={rows} onChangeText={(value) => resize(value, cols)} keyboardType="number-pad" style={{ flex: 1 }} />
              <Field label="Columns (1–12)" value={cols} onChangeText={(value) => resize(rows, value)} keyboardType="number-pad" style={{ flex: 1 }} />
            </View>
            <Text style={{ color: colors.gray700, fontWeight: '600' }}>Decks</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {decks.map((deck) => <Chip key={deck} label={deck} selected={activeDeck === deck} onPress={() => setActiveDeck(deck)} />)}
              <Chip
                label={decks.includes('UPPER') ? 'Remove upper' : 'Add upper'}
                selected={false}
                onPress={() => toggleDeck('UPPER')}
              />
            </View>
            <Text style={{ color: colors.gray500, fontSize: 12 }}>Editing {activeDeck.toLowerCase()} deck. Empty cells remain aisles.</Text>
          </Card>

          {Number.isInteger(rowCount) && Number.isInteger(colCount) && rowCount > 0 && colCount > 0 && rowCount <= 20 && colCount <= 12 ? (
            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Heading style={{ fontSize: 19 }}>{activeDeck} deck</Heading>
                <Badge label={`${seats.filter((seat) => seat.deck === activeDeck).length} seats`} tone="blue" />
              </View>
              <View style={{ borderWidth: 2, borderColor: colors.gray300, borderRadius: 28, padding: 12, backgroundColor: colors.white, gap: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 }}>
                  <View style={{ alignItems: 'center', gap: 3 }}>
                    <View style={{ width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: colors.gray500, alignItems: 'center', justifyContent: 'center' }}>
                      <View style={{ width: 2, height: 16, backgroundColor: colors.gray500 }} />
                    </View>
                    <Text style={{ color: colors.gray500, fontSize: 9, fontWeight: '700' }}>DRIVER</Text>
                  </View>
                  <View style={{ flex: 1, alignItems: 'center', gap: 5 }}>
                    <Text style={{ color: colors.gray500, fontSize: 10, fontWeight: '700', letterSpacing: 1.2 }}>FRONT OF BUS</Text>
                    <View style={{ height: 5, width: '72%', borderRadius: 4, backgroundColor: colors.gray200 }} />
                  </View>
                  <View style={{ width: 38 }} />
                </View>
                <View style={{ gap: 7 }}>
                {Array.from({ length: rowCount }, (_, row) => (
                  <View key={`row-${row}`} style={{ flexDirection: 'row', gap: 5 }}>
                    {Array.from({ length: colCount }, (_, col) => {
                      const seat = seats.find((item) => item.deck === activeDeck && item.row === row && item.col === col);
                      const aisleSpace = colCount >= 3 && col === Math.floor(colCount / 2) && !seat;
                      const selected = seat ? seatKey(seat) === selectedSeatKey : `${activeDeck}-${row}-${col}` === selectedSeatKey;
                      return (
                        <Pressable
                          key={`${row}-${col}`}
                          onPress={() => selectCell(row, col)}
                          accessibilityRole="button"
                          accessibilityLabel={seat ? `Edit seat ${seat.seatNo}` : aisleSpace ? `Add seat at aisle, row ${row + 1}` : `Add seat at row ${row + 1}, column ${col + 1}`}
                          style={{
                            flex: 1,
                            minHeight: 54,
                            borderWidth: seat ? 1.5 : 1,
                            borderRadius: 9,
                            borderStyle: seat || aisleSpace ? 'solid' : 'dashed',
                            borderColor: selected ? colors.brand600 : aisleSpace ? colors.gray100 : seat?.type === 'SLEEPER' ? colors.amber500 : seat ? colors.blue200 : colors.gray200,
                            backgroundColor: selected ? colors.brand50 : aisleSpace ? colors.gray100 : seat?.type === 'SLEEPER' ? colors.amber50 : seat ? colors.blue50 : colors.gray50,
                            justifyContent: 'center',
                            alignItems: 'center',
                            gap: 3,
                            paddingHorizontal: 1,
                          }}
                        >
                          {seat ? (
                            <>
                              {seat.type === 'SLEEPER' ? (
                                <Ionicons name="bed-outline" size={18} color={colors.amber900} />
                              ) : (
                                <View style={{ alignItems: 'center', gap: 2 }}>
                                  <View style={{ width: 16, height: 7, borderWidth: 1.5, borderColor: selected ? colors.brand700 : colors.blue700, borderRadius: 3, backgroundColor: colors.white }} />
                                  <View style={{ width: 22, height: 6, borderWidth: 1.5, borderColor: selected ? colors.brand700 : colors.blue700, borderRadius: 3, backgroundColor: colors.white }} />
                                </View>
                              )}
                              <Text numberOfLines={1} style={{ color: colors.gray700, fontSize: 9, fontWeight: '700' }}>{seat.seatNo}</Text>
                            </>
                          ) : aisleSpace ? (
                            row === 0 ? <Text style={{ color: colors.gray400, fontSize: 8, fontWeight: '700' }}>AISLE</Text> : null
                          ) : (
                            <Ionicons name="add" size={15} color={colors.gray400} />
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
                </View>
                <Text style={{ alignSelf: 'center', color: colors.gray400, fontSize: 9, fontWeight: '700', letterSpacing: 1 }}>REAR OF BUS</Text>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                {[
                  { label: 'Seat', backgroundColor: colors.blue50, borderColor: colors.blue200 },
                  { label: 'Sleeper', backgroundColor: colors.amber50, borderColor: colors.amber200 },
                  { label: 'Empty position', backgroundColor: colors.gray50, borderColor: colors.gray200 },
                ].map((item) => (
                  <View key={item.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <View style={{ width: 15, height: 15, borderRadius: 4, borderWidth: 1, borderColor: item.borderColor, backgroundColor: item.backgroundColor }} />
                    <Text style={{ color: colors.gray600, fontSize: 11 }}>{item.label}</Text>
                  </View>
                ))}
              </View>
              <Text style={{ color: colors.gray500, fontSize: 12 }}>Tap an empty position to add a seat. Select a seat to edit it; remove one to make that space available.</Text>
            </Card>
          ) : null}

          {selectedSeat ? (
            <Card>
              <Heading style={{ fontSize: 19 }}>Seat settings</Heading>
              <Field label="Seat number" value={selectedSeat.seatNo} onChangeText={(value) => updateSelected('seatNo', value)} autoCapitalize="characters" />
              <Text style={{ color: colors.gray700, fontWeight: '600' }}>Seat type</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {(['SEATER', 'SLEEPER'] as SeatType[]).map((type) => <Chip key={type} label={type} selected={selectedSeat.type === type} onPress={() => updateSelected('type', type)} />)}
              </View>
              <Text style={{ color: colors.gray700, fontWeight: '600' }}>Orientation</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {(['VERTICAL', 'HORIZONTAL'] as Orientation[]).map((orientation) => <Chip key={orientation} label={orientation} selected={selectedSeat.orientation === orientation} onPress={() => updateSelected('orientation', orientation)} />)}
              </View>
              <Field label="Extra charge for sleeper/seater (₹)" value={String(selectedSeat.addOn)} onChangeText={(value) => updateSelected('addOn', Number(value) || 0)} keyboardType="decimal-pad" />
              <Text style={{ color: colors.gray700, fontWeight: '600' }}>Gender restriction</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {(['ANY', 'FEMALE', 'MALE'] as GenderRestriction[]).map((restriction) => <Chip key={restriction} label={restriction === 'ANY' ? 'Anyone' : `${restriction} only`} selected={selectedSeat.genderRestriction === restriction} onPress={() => updateSelected('genderRestriction', restriction)} />)}
              </View>
              <Button
                title="Remove seat (make aisle)"
                variant="danger"
                onPress={() => {
                  setSeats((current) => current.filter((seat) => seatKey(seat) !== selectedSeatKey));
                  setSelectedSeatKey(null);
                }}
              />
            </Card>
          ) : null}

          <Button title="Save seat layout" onPress={() => void saveLayout()} loading={saving} disabled={deletingLayoutId !== null} />
        </>
      ) : null}

      <Heading style={{ fontSize: 20 }}>Saved layouts ({configuredLayouts.length})</Heading>
      {configuredLayouts.length === 0 ? <Notice tone="info">No saved layouts yet. Choose a bus and save its seat layout to see it here.</Notice> : null}
      {configuredLayouts.map((layout) => (
        <Card key={layout.id}>
          <Text style={{ color: colors.gray950, fontWeight: '700' }}>{layout.busNumber}</Text>
          <Badge label={`${layout.seats.length} seats · ${layout.decks.length} deck${layout.decks.length === 1 ? '' : 's'} · ${layout.rows} × ${layout.cols}`} tone="green" />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Button title="Edit layout" variant="outline" small onPress={() => {
                const bus = buses.find((item) => item.busNumber.trim().toLowerCase() === layout.busNumber.trim().toLowerCase());
                if (bus) selectBus(bus);
              }} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title="Delete layout"
                variant="danger"
                small
                loading={deletingLayoutId === layout.id}
                disabled={saving || (deletingLayoutId !== null && deletingLayoutId !== layout.id)}
                onPress={() => deleteLayout(layout)}
              />
            </View>
          </View>
        </Card>
      ))}
    </Screen>
  );
}
