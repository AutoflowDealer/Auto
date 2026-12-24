import { Download } from "lucide-react";
import { outlineButton } from "@/components/page-kit/styles";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import type { LotCar } from "./lotView";
import { carText } from "./lotWords";
import type { LotSaid } from "./useLotReads";

/** Browsers drop downloads that start in the same moment. */
const BETWEEN_DOWNLOADS_MS = 200;

async function savePhoto(car: LotCar, url: string, index: number) {
  const response = await fetch(url);
  const file = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = file;
  link.download = `${car.make}-${car.model}-image-${index + 1}.jpg`.replace(/\s+/g, "-").toLowerCase();
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(file);
}

export function GalleryDialog({ car, said, onClose }: Readonly<{ car: LotCar; said: LotSaid; onClose: () => void }>) {
  const { t } = said;
  const photos = (car.imageUrls ?? []).filter((url): url is string => Boolean(url));

  async function saveOne(url: string, index: number) {
    try {
      await savePhoto(car, url, index);
    } catch (error) {
      console.error("Error downloading image:", error);
      toast.error(t("FailedToDownloadImage"));
    }
  }

  async function saveAll() {
    const id = toast.loading(t("DownloadingImages"));
    try {
      for (const [index, url] of photos.entries()) {
        await savePhoto(car, url, index);
        await new Promise((resolve) => setTimeout(resolve, BETWEEN_DOWNLOADS_MS));
      }
      toast.success(t("AllImagesDownloaded"), { id });
    } catch (error) {
      console.error("Error downloading images:", error);
      toast.error(t("FailedToDownloadImages"), { id });
    }
  }

  return (
    <WorkDialog title={t("LotPhotos")} about={<p className="font-bold">{carText(said, car)}</p>} onClose={onClose}>
      {photos.length === 0 ? (
        <p>{t("LotNoPhotos")}</p>
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-2">
            {photos.map((url, index) => (
              <li key={url}>
                {/* eslint-disable-next-line @next/next/no-img-element -- The storage makes these addresses as it answers, so Next cannot list them. */}
                <img src={url} alt={interpolate(t("VehicleImageAlt"), { index: index + 1 })} className="aspect-[4/3] w-full rounded-xl object-cover" />
                <button type="button" onClick={() => saveOne(url, index)} className={cn(outlineButton, "mt-2 w-full gap-2 px-3")}>
                  <Download aria-hidden className="size-4" />
                  {interpolate(t("LotDownloadPhoto"), { n: index + 1 })}
                </button>
              </li>
            ))}
          </ul>
          {photos.length > 1 && (
            <button type="button" onClick={saveAll} className={cn(outlineButton, "mt-5")}>
              {t("LotDownloadPhotos")}
            </button>
          )}
        </>
      )}
    </WorkDialog>
  );
}
