"""Pure Python handlers. JSON in stdin and stdout; no web-framework dependency."""
import json
import math
import os
import re
import sys
from pathlib import Path


def number(value, name, positive=False):
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        raise ValueError(f'{name}: ожидается число.')
    try:
        result = float(value)
    except (ValueError, TypeError, OverflowError):
        raise ValueError(f'{name}: ожидается конечное число.')
    if not math.isfinite(result) or (positive and result <= 0):
        raise ValueError(f'{name}: ожидается конечное положительное число.' if positive else f'{name}: ожидается конечное число.')
    return result


def euclidean(data):
    x, y = data.get('x'), data.get('y')
    if not isinstance(x, list) or not isinstance(y, list) or not 1 <= len(x) <= 1000 or len(x) != len(y):
        raise ValueError('x и y должны быть массивами одинаковой длины от 1 до 1000.')
    differences = [number(a, 'x') - number(b, 'y') for a, b in zip(x, y)]
    distance = math.hypot(*differences)
    if not math.isfinite(distance):
        raise ValueError('Результат выходит за допустимый числовой диапазон.')
    return {'distance': distance, 'dimensions': len(x)}


def figure_area(figure):
    kind = figure.get('type')
    if kind == 'circle':
        radius = number(figure.get('radius'), 'radius', True)
        return math.pi * radius ** 2
    if kind == 'square':
        return number(figure.get('side'), 'side', True) ** 2
    if kind == 'rectangle':
        return number(figure.get('width'), 'width', True) * number(figure.get('height'), 'height', True)
    if kind == 'triangle':
        sides = sorted(number(figure.get(k), k, True) for k in ('a', 'b', 'c'))
        a, b, c = sides
        if a + b <= c:
            raise ValueError('Стороны не образуют треугольник.')
        semiperimeter = (a + b + c) / 2
        return math.sqrt(semiperimeter * (semiperimeter-a) * (semiperimeter-b) * (semiperimeter-c))
    raise ValueError('Неизвестный тип фигуры в источнике данных.')


def figures(data, source=None):
    # The source can be configured by the service owner, never by an arbitrary request path.
    source = Path(source or os.environ.get('FIGURES_DATA_FILE') or Path(__file__).with_name('figures.json'))
    records = json.loads(source.read_text(encoding='utf-8'))
    if not isinstance(records, list):
        raise ValueError('Источник должен содержать список фигур.')
    ids = data.get('ids')
    if ids is None and data.get('param') is not None:
        if not isinstance(data['param'], str) or not re.fullmatch(r'\s*\d+(?:[ ,]+\d+)*\s*', data['param']):
            raise ValueError('param: перечислите номера фигур через пробел или запятую.')
        ids = [int(x) for x in re.split(r'[ ,]+', data['param'].strip())]
    if ids is not None and (not isinstance(ids, list) or len(ids) > 100 or any(isinstance(i, bool) or not isinstance(i, int) or i < 0 for i in ids)):
        raise ValueError('ids должен быть массивом неотрицательных целых номеров, не более 100.')
    scale = number(data.get('scale', 1), 'scale', True)
    if scale > 100:
        raise ValueError('scale не должен превышать 100.')
    by_id = {f['id']: f for f in records}
    if ids is not None and any(i not in by_id for i in ids):
        raise ValueError('В источнике нет фигуры с указанным номером.')
    selected = records if ids is None else [by_id[i] for i in ids]
    result = []
    for figure in selected:
        area = figure_area(figure) * scale ** 2
        if not math.isfinite(area):
            raise ValueError('Площадь выходит за допустимый числовой диапазон.')
        result.append({**figure, 'area': area})
    return {'figures': result, 'count': len(result), 'scale': scale, 'source': source.name}


def handle(name, data):
    if not isinstance(data, dict):
        raise ValueError('Ожидается JSON-объект.')
    if name == 'distance':
        return euclidean(data)
    if name == 'figures':
        return figures(data)
    raise ValueError('Неизвестная Python-функция.')


if __name__ == '__main__':
    try:
        data = json.loads(sys.stdin.read())
        result = {'data': handle(sys.argv[1], data), 'runtime': 'Python'}
    except (ValueError, TypeError, KeyError, OverflowError) as error:
        result = {'error': str(error), 'status': 400}
    except Exception:
        result = {'error': 'Ошибка чтения источника или выполнения Python-функции.', 'status': 500}
    print(json.dumps(result, ensure_ascii=False, allow_nan=False))
