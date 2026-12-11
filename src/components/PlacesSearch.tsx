import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { MapPin, Search, X } from 'lucide-react';

export interface SelectedWorldLocation {
  name: string;
  region: string;
  lat: number;
  lng: number;
}

interface PlacesSearchProps {
  onSelectLocation: (loc: SelectedWorldLocation) => void;
  onQuotaExceeded: () => void;
}

interface PlaceLocationResult {
  lat: () => number;
  lng: () => number;
}

interface PlaceInstance {
  displayName?: string;
  formattedAddress?: string;
  location?: PlaceLocationResult;
  fetchFields: (opts: { fields: string[] }) => Promise<unknown>;
}

interface PlacePredictionItem {
  placeId?: string;
  text?: { text: string };
  mainText?: { text: string };
  secondaryText?: { text: string };
  toPlace: () => PlaceInstance;
}

interface AutocompleteSuggestionItem {
  placePrediction?: PlacePredictionItem;
}

interface PlacesLibraryShape {
  AutocompleteSessionToken: new () => unknown;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions: (req: {
      input: string;
      sessionToken?: unknown;
    }) => Promise<{ suggestions?: AutocompleteSuggestionItem[] }>;
  };
}

/**
 * Modern Google Maps Places API (New) destination search using
 * AutocompleteSuggestion.fetchAutocompleteSuggestions + AutocompleteSessionToken + Place.fetchFields.
 */
export const PlacesSearch: React.FC<PlacesSearchProps> = ({
  onSelectLocation,
  onQuotaExceeded,
}) => {
  const placesLib = useMapsLibrary('places') as unknown as PlacesLibraryShape | null;
  const sessionTokenRef = useRef<unknown | null>(null);
  const debounceRef = useRef<number | null>(null);

  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<AutocompleteSuggestionItem[]>([]);

  useEffect(() => {
    if (!placesLib) return;
    if (debounceRef.current) window.clearTimeout(debounceRef.current);

    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setLoading(false);
      return;
    }

    debounceRef.current = window.setTimeout(async () => {
      try {
        const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new AutocompleteSessionToken();
        }
        setLoading(true);
        const res = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
        });
        setSuggestions(res?.suggestions ?? []);
      } catch (err) {
        const msg = String(err ?? '');
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429')
        ) {
          onQuotaExceeded();
        }
        setSuggestions([]);
      } finally {
        setLoading(false);
      }
    }, 240);

    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [placesLib, query, onQuotaExceeded]);

  const handleSelect = useCallback(
    async (suggestion: AutocompleteSuggestionItem) => {
      if (!suggestion.placePrediction) return;
      try {
        const place = suggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location'],
        });

        const loc = place.location;
        if (loc) {
          onSelectLocation({
            name: place.displayName || suggestion.placePrediction.mainText?.text || 'Destination',
            region:
              place.formattedAddress ||
              suggestion.placePrediction.secondaryText?.text ||
              'Global 3D View',
            lat: loc.lat(),
            lng: loc.lng(),
          });
        }
      } catch (err) {
        const msg = String(err ?? '');
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429')
        ) {
          onQuotaExceeded();
        }
      } finally {
        // Consume and reset session token after Place.fetchFields
        sessionTokenRef.current = null;
        setSuggestions([]);
        setQuery('');
        setOpen(false);
      }
    },
    [onSelectLocation, onQuotaExceeded]
  );

  return (
    <div className="relative w-56 sm:w-64">
      <div className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#090d16]/90 px-3 py-1.5 text-sm text-slate-100 focus-within:border-amber-400/70">
        <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder="Fly anywhere on Earth..."
          aria-label="Search destination"
          className="w-full bg-transparent text-xs text-slate-100 placeholder:text-slate-400 focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSuggestions([]);
            }}
            aria-label="Clear search"
            className="text-slate-400 hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (suggestions.length > 0 || loading) && (
        <div className="absolute right-0 left-0 top-full z-40 mt-1.5 max-h-64 overflow-y-auto rounded-lg border border-white/15 bg-[#090d16]/95 py-1 shadow-2xl">
          {loading && suggestions.length === 0 && (
            <div className="px-3 py-2 text-xs text-slate-400">Searching places...</div>
          )}
          {suggestions.map((item, idx) => {
            const pred = item.placePrediction;
            if (!pred) return null;
            return (
              <button
                key={pred.placeId || idx}
                type="button"
                onClick={() => handleSelect(item)}
                className="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-white/10"
              >
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-slate-100">
                    {pred.mainText?.text ?? pred.text?.text}
                  </span>
                  {pred.secondaryText?.text && (
                    <span className="block truncate text-[11px] text-slate-400">
                      {pred.secondaryText.text}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
