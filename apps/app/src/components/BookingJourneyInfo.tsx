import { Linking, Pressable, Text, View } from 'react-native';
import type { BookingJourneyDetails } from '@rajveer/shared';
import { formatDateTime } from '@/lib/format';
import { colors } from '@/lib/theme';
import { Card, Heading } from '@/components/ui';
import { BusPhotoThumbnail } from '@/components/BusPhotoThumbnail';

function ContactRow({ label, phone }: { label: string; phone: string | null }) {
  if (!phone) return null;
  return (
    <Pressable onPress={() => void Linking.openURL(`tel:${phone}`)}>
      <Text style={{ color: colors.brand700, fontSize: 14 }}>{label}: {phone}</Text>
    </Pressable>
  );
}

function MapsLink({ label, url }: { label: string; url: string | null }) {
  if (!url) return null;
  return (
    <Pressable onPress={() => void Linking.openURL(url)}>
      <Text style={{ color: colors.brand700, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export function BookingJourneyInfo({ details }: { details: BookingJourneyDetails }) {
  const amenities = [
    ...details.bus.amenities,
    ...(details.bus.hasWifi ? ['Wi-Fi'] : []),
    ...(details.bus.hasChargingPoints ? ['Charging points'] : []),
  ].filter((value, index, values) => values.indexOf(value) === index);

  return (
    <Card style={{ gap: 12 }}>
      <View style={{ gap: 5 }}>
        <Heading style={{ fontSize: 17 }}>Operator information</Heading>
        <Text style={{ color: colors.gray700 }}>{details.operator.name}</Text>
        <ContactRow label="Owner / operator" phone={details.operator.ownerPhone} />
        <ContactRow label="Support" phone={details.operator.supportPhone} />
        <ContactRow label="Emergency" phone={details.operator.emergencyPhone} />
      </View>

      <View style={{ borderTopWidth: 1, borderTopColor: colors.gray100, paddingTop: 10, gap: 5 }}>
        <Text style={{ color: colors.gray950, fontWeight: '700' }}>Bus and route details</Text>
        <BusPhotoThumbnail url={details.bus.imageGallery[0]?.url} width={64} />
        <Text style={{ color: colors.gray600 }}>{details.bus.type.replace(/_/g, ' ')} · {details.bus.busNumber}</Text>
        <Text style={{ color: colors.gray600 }}>{amenities.join(' · ') || 'No amenities listed'}</Text>
        <Text style={{ color: colors.gray700, fontWeight: '600' }}>Boarding · {details.route.pickupPoint || details.route.source}</Text>
        {details.route.pickupAddress ? <Text style={{ color: colors.gray500 }}>{details.route.pickupAddress}</Text> : null}
        <MapsLink label="Open pickup in Google Maps" url={details.route.pickupMapsUrl} />
        <Text style={{ color: colors.gray700, fontWeight: '600', marginTop: 4 }}>Drop · {details.route.dropPoint || details.route.destination}</Text>
        {details.route.dropAddress ? <Text style={{ color: colors.gray500 }}>{details.route.dropAddress}</Text> : null}
        <MapsLink label="Open drop in Google Maps" url={details.route.dropMapsUrl} />
      </View>

      <View style={{ borderTopWidth: 1, borderTopColor: colors.gray100, paddingTop: 10, gap: 8 }}>
        <Text style={{ color: colors.gray950, fontWeight: '700' }}>Trip timeline</Text>
        <Text style={{ color: colors.gray700 }}>Current status: {details.trip.journeyStatus.replace(/_/g, ' ')}</Text>
        {details.trip.statusHistory.map((event) => (
          <View key={event.id} style={{ borderLeftWidth: 2, borderLeftColor: colors.brand600, paddingLeft: 10 }}>
            <Text style={{ color: colors.gray700, fontWeight: '600' }}>{event.status.replace(/_/g, ' ')}</Text>
            <Text style={{ color: colors.gray500, fontSize: 12 }}>{formatDateTime(event.createdAt)}</Text>
          </View>
        ))}
        {details.trip.statusHistory.length === 0 ? <Text style={{ color: colors.gray500 }}>Trip updates will appear here.</Text> : null}
      </View>
    </Card>
  );
}
