"use client";

import type { BookingJourneyDetails } from "@rajveer/shared";
import { useLanguage } from "@/components/LanguageProvider";
import { formatDateTime } from "@/lib/formatDate";
import { BusPhotoFrame } from "@/components/BusPhotoFrame";

function ContactLink({ label, phone }: { label: string; phone: string | null }) {
  if (!phone) return null;
  return (
    <p className="text-sm text-gray-700">
      {label}: <a className="font-semibold text-brand-700 hover:text-brand-900" href={`tel:${phone}`}>{phone}</a>
    </p>
  );
}

export default function BookingJourneyInfo({ details }: { details: BookingJourneyDetails }) {
  const { hindi } = useLanguage();
  return (
    <div className="mt-4 space-y-4 rounded-lg bg-gray-50 p-4">
      <section>
        <h4 className="font-semibold text-gray-900">{hindi ? "ऑपरेटर जानकारी" : "Operator information"}</h4>
        <p className="mt-1 text-sm text-gray-700">{details.operator.name}</p>
        <div className="mt-1 space-y-1">
          <ContactLink label={hindi ? "मालिक/ऑपरेटर" : "Owner/operator"} phone={details.operator.ownerPhone} />
          <ContactLink label={hindi ? "सहायता" : "Support"} phone={details.operator.supportPhone} />
          <ContactLink label={hindi ? "आपातकालीन संपर्क" : "Emergency"} phone={details.operator.emergencyPhone} />
        </div>
      </section>

      <section>
        <h4 className="font-semibold text-gray-900">{hindi ? "बस और मार्ग विवरण" : "Bus and route details"}</h4>
        <BusPhotoFrame url={details.bus.imageGallery[0]?.url} alt={details.bus.busNumber} width={120} aspect="square" className="mt-2 w-16" />
        <p className="mt-1 text-sm text-gray-700">{details.bus.type.replace(/_/g, " ")} · {details.bus.busNumber}</p>
        <p className="mt-1 text-sm text-gray-600">
          {[...details.bus.amenities, ...(details.bus.hasWifi ? ["Wi-Fi"] : []), ...(details.bus.hasChargingPoints ? ["Charging points"] : [])]
            .filter((value, index, values) => values.indexOf(value) === index)
            .join(" · ") || "No amenities listed"}
        </p>
        <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <p className="font-medium text-gray-800">{hindi ? "बोर्डिंग" : "Boarding"} · {details.route.pickupPoint || details.route.source}</p>
            {details.route.pickupAddress && <p className="text-gray-600">{details.route.pickupAddress}</p>}
            {details.route.pickupMapsUrl && <a className="font-medium text-brand-700" href={details.route.pickupMapsUrl} target="_blank" rel="noopener noreferrer">{hindi ? "Google Maps में बोर्डिंग स्थान खोलें" : "Open pickup in Google Maps"}</a>}
          </div>
          <div>
            <p className="font-medium text-gray-800">{hindi ? "ड्रॉप" : "Drop"} · {details.route.dropPoint || details.route.destination}</p>
            {details.route.dropAddress && <p className="text-gray-600">{details.route.dropAddress}</p>}
            {details.route.dropMapsUrl && <a className="font-medium text-brand-700" href={details.route.dropMapsUrl} target="_blank" rel="noopener noreferrer">{hindi ? "Google Maps में ड्रॉप स्थान खोलें" : "Open drop in Google Maps"}</a>}
          </div>
        </div>
      </section>

      <section>
        <h4 className="font-semibold text-gray-900">{hindi ? "यात्रा की समयरेखा" : "Trip timeline"}</h4>
        <p className="mt-1 text-sm font-medium text-gray-700">
          {hindi ? "वर्तमान स्थिति" : "Current status"}: {details.trip.journeyStatus.replace(/_/g, " ")}
        </p>
        <ol className="mt-2 space-y-2 border-l-2 border-brand-200 pl-4">
          {details.trip.statusHistory.map((event) => (
            <li key={event.id} className="relative text-sm">
              <span className="absolute -left-[1.35rem] top-1 h-2 w-2 rounded-full bg-brand-600" />
              <p className="font-medium text-gray-800">{event.status.replace(/_/g, " ")}</p>
              <time className="text-xs text-gray-500">{formatDateTime(event.createdAt)}</time>
            </li>
          ))}
          {details.trip.statusHistory.length === 0 && <li className="text-sm text-gray-500">{hindi ? "यात्रा अपडेट यहां दिखाई देंगे।" : "Trip updates will appear here."}</li>}
        </ol>
      </section>
    </div>
  );
}
