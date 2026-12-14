"""Coordinate helpers for the cached Amap tile grid (lat, lon order)."""
import math

A = 6378245.0
EE = 0.00669342162296594323
LAT = 23.0655
LON = 113.3927
M_LON = 111320 * math.cos(math.radians(LAT))


def wgs_to_gcj(lat: float, lon: float) -> tuple[float, float]:
    x, y = lon - 105, lat - 35
    dl = -100 + 2*x + 3*y + .2*y*y + .1*x*y + .2*math.sqrt(abs(x))
    dl += (20*math.sin(6*x*math.pi) + 20*math.sin(2*x*math.pi))*2/3
    dl += (20*math.sin(y*math.pi) + 40*math.sin(y/3*math.pi))*2/3
    dl += (160*math.sin(y/12*math.pi) + 320*math.sin(y*math.pi/30))*2/3
    dn = 300 + x + 2*y + .1*x*x + .1*x*y + .1*math.sqrt(abs(x))
    dn += (20*math.sin(6*x*math.pi) + 20*math.sin(2*x*math.pi))*2/3
    dn += (20*math.sin(x*math.pi) + 40*math.sin(x/3*math.pi))*2/3
    dn += (150*math.sin(x/12*math.pi) + 300*math.sin(x/30*math.pi))*2/3
    rad = math.radians(lat)
    magic = 1 - EE*math.sin(rad)**2
    dl = dl*180 / (A*(1-EE)/(magic*math.sqrt(magic))*math.pi)
    dn = dn*180 / (A/math.sqrt(magic)*math.cos(rad)*math.pi)
    return lat + dl, lon + dn


def gcj_to_wgs(lat: float, lon: float) -> tuple[float, float]:
    result = (lat, lon)
    for _ in range(6):
        glat, glon = wgs_to_gcj(*result)
        result = (result[0] + lat - glat, result[1] + lon - glon)
    return result


def tile_xy(lat: float, lon: float) -> tuple[float, float]:
    return ((lon+180)/360*2**18,
            (1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*2**18)


AMAP_CENTER = tuple(int(v) for v in tile_xy(*wgs_to_gcj(LAT, LON)))


def amap_pixel_to_local(px: float, py: float, origin: tuple[float, float]) -> tuple[float, float]:
    wx = px + (AMAP_CENTER[0]-6)*256
    wy = py + (AMAP_CENTER[1]-6)*256
    lon = wx/(256*2**18)*360-180
    lat = math.degrees(math.atan(math.sinh(math.pi*(1-2*wy/(256*2**18)))))
    lat, lon = gcj_to_wgs(lat, lon)
    return (lon-origin[1])*M_LON, (lat-origin[0])*111320
